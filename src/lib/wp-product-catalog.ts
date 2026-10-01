import { revalidateTag, unstable_cache } from "next/cache";
import { fetchAllPages } from "./api";
import {
  normalizeProduct,
  productToSourceUrl,
  validateNormalizedProduct,
  type NormalizedProduct,
  type ProductValidationIssue,
} from "./migration-products";
import { mapSourceUrls, summarizeUrlMappings } from "./migration-foundation";
import {
  fetchWooCommercePage,
  type SourceConnection,
} from "./wordpress-connector";

/**
 * The one place the WooCommerce product catalog is read and checked.
 *
 * Preflight (which validates the catalog and returns counts to the UI) and the
 * import route (which needs the normalised products to write to Shopify) both
 * need the exact same crawl. They used to each declare their own
 * `unstable_cache` wrapper around an identical fetcher, so a cache miss meant
 * walking the whole store twice, and the two entries could disagree.
 *
 * The cache key is derived from the connection id alone, so both callers hit the
 * same entry regardless of which route warms it.
 */
const CATALOG_TAG = "wp-product-catalog";

export type ProductCheck = {
  product: NormalizedProduct;
  validation: { valid: boolean; issues: ProductValidationIssue[] };
};

/** The per-product shape the browser needs: enough to render, nothing more. */
export type ProductCheckSummary = {
  sourceId: string;
  title: string;
  imageCount: number;
  variantCount: number;
  valid: boolean;
};

export type ProductPreflight = {
  counts: {
    total: number;
    valid: number;
    invalid: number;
    errors: number;
    warnings: number;
  };
  urlSummary: Record<string, number>;
  products: ProductCheckSummary[];
};

/** Drops the cached catalog so the next read crawls WooCommerce again. */
export function invalidateProductCatalog(connection: SourceConnection): void {
  revalidateTag(`${CATALOG_TAG}:${connection.id}`);
}

/** The normalised catalog, shared by every reader. Cached for an hour. */
export function getProductCatalog(
  connection: SourceConnection,
): Promise<NormalizedProduct[]> {
  return unstable_cache(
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
    { revalidate: 60 * 60, tags: [`${CATALOG_TAG}:${connection.id}`] },
  )();
}

function summarize(checked: ProductCheck[]): ProductPreflight {
  const counts = checked.reduce(
    (summary, { validation }) => {
      summary.total += 1;
      summary[validation.valid ? "valid" : "invalid"] += 1;
      summary.errors += validation.issues.filter(
        (issue) => issue.severity === "error",
      ).length;
      summary.warnings += validation.issues.filter(
        (issue) => issue.severity === "warning",
      ).length;
      return summary;
    },
    { total: 0, valid: 0, invalid: 0, errors: 0, warnings: 0 },
  );

  return {
    counts,
    urlSummary: summarizeUrlMappings(
      mapSourceUrls(checked.map(({ product }) => productToSourceUrl(product))),
    ),
    products: checked.map(({ product, validation }) => ({
      sourceId: product.sourceId,
      title: product.title,
      imageCount: product.images.length,
      variantCount: product.variants.length,
      valid: validation.valid,
    })),
  };
}

/** Validates the whole catalog and reduces it to what the UI renders. */
export async function runProductPreflight(
  connection: SourceConnection,
): Promise<ProductPreflight> {
  const catalog = await getProductCatalog(connection);
  return summarize(
    catalog.map((product) => ({
      product,
      validation: validateNormalizedProduct(product),
    })),
  );
}

/**
 * Validates only the ids an import actually selected.
 *
 * A selection is a small slice of a catalog that is already validated and
 * cached, so filtering first avoids re-running validation over every product in
 * the store to import twenty of them.
 */
export async function checkSelectedProducts(
  connection: SourceConnection,
  selectedIds: readonly string[],
): Promise<Map<string, ProductCheck>> {
  const wanted = new Set(selectedIds);
  const catalog = await getProductCatalog(connection);
  const checked = new Map<string, ProductCheck>();
  for (const product of catalog) {
    if (!wanted.has(product.sourceId)) continue;
    checked.set(product.sourceId, {
      product,
      validation: validateNormalizedProduct(product),
    });
  }
  return checked;
}
