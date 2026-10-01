import { pool, requireUser } from "@/lib";
import {
  createShopifyImportJob,
  listShopifyLocations,
  type ShopifyImportJob,
} from "@/lib/shopify-connector";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import { checkSelectedProducts } from "@/lib/wp-product-catalog";
import { normalizeItemIds } from "@/lib/credit-ownership";
import { previewImportCredits } from "@/lib/import-credits";
import { NextRequest, NextResponse } from "next/server";

const BATCH_SIZE = 25;
const MAX_PRODUCTS_PER_IMPORT = 500;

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
  const productIds = normalizeItemIds(body?.productIds ?? []);
  if (productIds.length === 0)
    return NextResponse.json(
      { message: "Select at least one product" },
      { status: 400 },
    );
  if (productIds.length > MAX_PRODUCTS_PER_IMPORT)
    return NextResponse.json(
      {
        message: `Select no more than ${MAX_PRODUCTS_PER_IMPORT} products per import request`,
      },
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
  // One connector call serves both branches below: it is either the answer to
  // "which locations exist" or the check that the saved one is still active.
  const locations = await listShopifyLocations({
    connectionId: String(destination.id),
    channelSecret,
  });
  if (!locationId || !locations.some((location) => location.id === locationId))
    return NextResponse.json(
      {
        message: locationId
          ? "The selected Shopify inventory location is no longer active"
          : "Select an active Shopify inventory location before importing",
        locations,
      },
      { status: 409 },
    );

  try {
    // Reads the same cached catalog the preflight check uses, and validates only
    // the selected ids. The previous inline `unstable_cache` kept an identical
    // crawl under a different tag, so a cache miss walked the whole WooCommerce
    // store twice before anything was written.
    const checked = await checkSelectedProducts(source, productIds);
    const missing = productIds.filter((id) => !checked.has(id));
    const invalid = productIds.filter(
      (id) => checked.get(id) && !checked.get(id)!.validation.valid,
    );
    if (missing.length || invalid.length) {
      return NextResponse.json(
        {
          message: "Selection contains missing or invalid products",
          missing,
          invalid,
        },
        { status: 422 },
      );
    }
    const selected = productIds.map((id) => checked.get(id)!.product);

    // Cost is measured before any work starts and the import is refused if the
    // balance cannot cover it, exactly as the export pipeline does. The user
    // deselects items or buys credits and retries; nothing is started and then
    // left half-finished. Re-importing products that were migrated before costs
    // nothing, so those never block an import.
    const credits = await previewImportCredits({
      userId: user.id,
      project: projectName,
      itemIds: productIds,
    });
    if (!credits.affordable)
      return NextResponse.json(
        {
          message: `Insufficient credits. Required: ${credits.billable}, Available: ${credits.balance}`,
          reason: "INSUFFICIENT_CREDITS",
          credits: {
            ...credits,
            shortfall: credits.billable - credits.balance,
          },
        },
        { status: 402 },
      );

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
      { jobs, submitted: selected.length, credits },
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
