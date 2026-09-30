import { fetchAllPages, pool, requireUser } from "@/lib";
import {
  createShopifyImportJob,
  listShopifyLocations,
  type ShopifyImportJob,
} from "@/lib/shopify-connector";
import {
  fetchWooCommercePage,
  getWordPressSourceConnection,
} from "@/lib/wordpress-connector";
import {
  normalizeProduct,
  validateNormalizedProduct,
} from "@/lib/migration-products";
import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

const BATCH_SIZE = 25;
type ProductSelectionBody = { productIds?: string[] };

// The route creates every batch up front and then starts one processing slice per
// batch in parallel. Later slices are driven by the client's polling loop, so
// this handler stays short while still returning the first real results.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const body = (await req
    .json()
    .catch(() => null)) as ProductSelectionBody | null;
  const productIds = Array.from(
    new Set((body?.productIds ?? []).map(String).filter(Boolean)),
  );
  if (productIds.length === 0)
    return NextResponse.json(
      { message: "Select at least one product" },
      { status: 400 },
    );
  if (productIds.length > 500)
    return NextResponse.json(
      { message: "Select no more than 500 products per import request" },
      { status: 400 },
    );

  const source = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!source?.wooConsumerKey || !source.wooConsumerSecret)
    return NextResponse.json(
      { message: "Connected WooCommerce source not found" },
      { status: 404 },
    );
  const destinations = await pool.query(
    `SELECT id, destination_status, destination_credentials
       FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, user.id],
  );
  const destination = destinations[0];
  const channelSecret = destination?.destination_credentials?.channelSecret;
  if (
    destination?.destination_status !== "CONNECTED" ||
    typeof channelSecret !== "string"
  ) {
    return NextResponse.json(
      { message: "Shopify import channel is not connected" },
      { status: 409 },
    );
  }

  const locationId =
    typeof destination?.destination_credentials?.inventoryLocationId ===
    "string"
      ? destination.destination_credentials.inventoryLocationId
      : null;
  if (!locationId) {
    const locations = await listShopifyLocations({
      connectionId: String(destination.id),
      channelSecret,
    });
    return NextResponse.json(
      {
        message: "Select an active Shopify inventory location before importing",
        locations,
      },
      { status: 409 },
    );
  }
  const locations = await listShopifyLocations({
    connectionId: String(destination.id),
    channelSecret,
  });
  const selectedLocation = locations.find(
    (location) => location.id === locationId,
  );
  if (!selectedLocation)
    return NextResponse.json(
      {
        message: "The selected Shopify inventory location is no longer active",
        locations,
      },
      { status: 409 },
    );

  // The same cached catalog the preflight check uses. The two routes previously
  // kept identical query results under different cache keys, so every import
  // crawled the whole WooCommerce store twice before writing anything.
  const loadProducts = unstable_cache(
    async () => {
      const products = await fetchAllPages<unknown>((page) =>
        fetchWooCommercePage({
          connection: source,
          resource: "products",
          page,
          perPage: 100,
        }),
      );
      return products.map(normalizeProduct);
    },
    // Keyed identically to the preflight route so the two share one entry.
    ["wp-woo-products-v1", source.id],
    { revalidate: 60 * 60, tags: [`wp-product-preflight:${source.id}`] },
  );

  try {
    const allProducts = await loadProducts();
    const selected = allProducts.filter((product) =>
      productIds.includes(product.sourceId),
    );
    const missing = productIds.filter(
      (id) => !selected.some((product) => product.sourceId === id),
    );
    const invalid = selected.filter(
      (product) => !validateNormalizedProduct(product).valid,
    );
    if (missing.length || invalid.length) {
      return NextResponse.json(
        {
          message: "Selection contains missing or invalid products",
          missing,
          invalid: invalid.map((product) => product.sourceId),
        },
        { status: 422 },
      );
    }

    // Create one job per batch first: creation is cheap and gives the UI a job
    // id immediately. Processing is then driven slice by slice, so this request
    // never blocks until the whole batch has been written to Shopify.
    const created = [];
    for (let index = 0; index < selected.length; index += BATCH_SIZE) {
      const batch = selected.slice(index, index + BATCH_SIZE);
      created.push(
        await createShopifyImportJob({
          connectionId: String(destination.id),
          channelSecret,
          resource: "products",
          items: batch.map((product) => ({
            externalId: product.sourceId,
            payload: {
              ...product,
              inventoryLocationId: locationId,
            } as unknown as Record<string, unknown>,
          })),
        }),
      );
    }

    // Processing is driven slice by slice from the browser, so this request
    // returns the queued jobs immediately. Kicking a tick here as well would
    // make the click block for the whole duration of a batch, which is what made
    // the status card sit still and then jump to its final state.
    const jobs: ShopifyImportJob[] = created.map((job) => job.job);

    return NextResponse.json(
      { jobs, submitted: selected.length },
      { status: 202 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : "Unable to submit product import",
      },
      { status: 502 },
    );
  }
}
