import type { WordPressResource } from "@/lib/sharedResources";
import { blogPostsCsv, categoriesCsv } from "./posts";
import { customersCsv } from "./customers";
import { ordersCsv } from "./orders";
import { pagesCsv } from "./pages";
import { productsCsv } from "./products";
import { redirectsCsv } from "./redirects";

export { blogPostsCsv, categoriesCsv, customersCsv, ordersCsv, pagesCsv, productsCsv, redirectsCsv };
export {
  metafieldColumns,
  collectMetafieldHeaders,
  seoColumns,
} from "./metafields";
export {
  csvCell,
  readRendered,
  toCsv,
  toHandle,
  toTagList,
  stripHtml,
} from "./csv-utils";

/**
 * Resources the WP→Shopify CSV path can transform, by Shopify target:
 * - `products` → Shopify's native product CSV (Admin → Products → Import)
 * - `posts` → blog-post CSV (Matrixify-compatible; no native Shopify importer)
 * - `pages` → online-store page CSV (Matrixify-compatible)
 * - `categories` → collections CSV (Matrixify-compatible)
 */
export const SHOPIFY_CSV_RESOURCES: WordPressResource[] = [
  "products",
  "posts",
  "pages",
  "categories",
  "customers",
  "orders",
];

/**
 * Dispatches a batch of WordPress records to the right Shopify CSV mapper.
 *
 * Per-resource mappers are pure functions so each one can be unit-tested and
 * the export pipeline stays a thin orchestrator.
 */
export function generateShopifyCsv(
  resource: WordPressResource,
  items: any[],
): string {
  switch (resource) {
    case "products":
      return productsCsv(items);
    case "posts":
      return blogPostsCsv(items);
    case "pages":
      return pagesCsv(items);
    case "categories":
      return categoriesCsv(items);
    case "customers":
      return customersCsv(items);
    case "orders":
      return ordersCsv(items);
    default:
      throw new Error(
        `Shopify CSV export is not supported for resource "${resource}" yet`,
      );
  }
}
