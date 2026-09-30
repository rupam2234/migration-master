import { fetchAllPages, requireUser } from "@/lib";
import {
  fetchWooCommercePage,
  getWordPressSourceConnection,
} from "@/lib/wordpress-connector";
import {
  normalizeProduct,
  productToSourceUrl,
  validateNormalizedProduct,
} from "@/lib/migration-products";
import {
  mapSourceUrls,
  summarizeUrlMappings,
} from "@/lib/migration-foundation";
import { revalidateTag, unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection)
    return NextResponse.json(
      { message: "Connected WordPress source not found" },
      { status: 404 },
    );
  if (!connection.wooConsumerKey || !connection.wooConsumerSecret) {
    return NextResponse.json(
      { message: "WooCommerce is not connected for this project" },
      { status: 409 },
    );
  }

  // `?refresh=1` is an explicit user action ("Save & check products"), so drop
  // the cached catalog snapshot first — otherwise a check can report results up
  // to an hour old and the UI feels frozen even though it completed.
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  if (forceRefresh) {
    // One tag now covers the shared catalog; the import-specific tag is kept so
    // an older cached entry is still invalidated.
    revalidateTag(`wp-product-preflight:${connection.id}`);
    revalidateTag(`wp-import-products:${connection.id}`);
  }

  // The catalog is fetched once and shared by preflight and import. They used to
  // run the identical WooCommerce query under two different cache keys, so every
  // import crawled the whole store twice.
  const fetchCatalog = unstable_cache(
    async () => {
      const products = await fetchAllPages<unknown>((page) =>
        fetchWooCommercePage({
          connection,
          resource: "products",
          page,
          perPage: 100,
        }),
      );
      return products.map(normalizeProduct);
    },
    ["wp-woo-products-v1", connection.id],
    { revalidate: 60 * 60, tags: [`wp-product-preflight:${connection.id}`] },
  );

  const checkProducts = async () => {
    const normalized = await fetchCatalog();
    const results = normalized.map((product) => ({
      product,
      validation: validateNormalizedProduct(product),
    }));
    const mappings = mapSourceUrls(normalized.map(productToSourceUrl));
    const counts = results.reduce(
      (summary, result) => {
        summary.total += 1;
        summary[result.validation.valid ? "valid" : "invalid"] += 1;
        summary.errors += result.validation.issues.filter(
          (issue) => issue.severity === "error",
        ).length;
        summary.warnings += result.validation.issues.filter(
          (issue) => issue.severity === "warning",
        ).length;
        return summary;
      },
      { total: 0, valid: 0, invalid: 0, errors: 0, warnings: 0 },
    );

    return {
      counts,
      urlSummary: summarizeUrlMappings(mappings),
      products: results.map(({ product, validation }) => ({
        sourceId: product.sourceId,
        title: product.title,
        handle: product.handle,
        sourceUrl: product.sourceUrl,
        variantCount: product.variants.length,
        imageCount: product.images.length,
        validation,
      })),
    };
  };

  const load = unstable_cache(
    checkProducts,
    ["wp-product-preflight-v2", connection.id],
    { revalidate: 60 * 60, tags: [`wp-product-preflight:${connection.id}`] },
  );

  try {
    // `forceRefresh` still calls checkProducts directly: invalidating a tag and
    // reading it back inside the same request is not guaranteed to miss, which
    // would defeat the point of an explicit refresh. The underlying catalog is
    // shared with the import route, so a refresh only re-crawls once.
    return NextResponse.json(
      forceRefresh ? await checkProducts() : await load(),
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : "Unable to run product preflight",
      },
      { status: 502 },
    );
  }
}
