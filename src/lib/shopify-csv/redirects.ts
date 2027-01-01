import {
  pick,
  toCsv,
  toHandle,
} from "./csv-utils";

/**
 * WordPress URLs → Shopify URLs CSV for redirects.
 *
 * Shopify's URL redirect import (Admin → Online Store → Navigation → URL redirects)
 * uses a simple two-column CSV: Redirect from, Redirect to.
 *
 * Mapping:
 * - WordPress post/page/product URL path → "Redirect from" (relative path)
 * - Shopify handle → "Redirect to" (/products/handle, /pages/handle, /blogs/news/handle, etc.)
 * - Homepage → "/"
 */
export function redirectsCsv(items: Array<Record<string, unknown>>): string {
  const headers = ["Redirect from", "Redirect to"];

  const rows: unknown[][] = [];

  for (const item of items) {
    const url = String(pick(item, "url", "link", "permalink", "source_url") ?? "");
    if (!url) continue;

    // Extract path from full URL
    const path = extractUrlPath(url);
    if (!path || path === "/") {
      // Homepage redirect
      rows.push(["/", "/"]);
      continue;
    }

    // Determine Shopify target based on resource type
    const resource = String(pick(item, "resource", "type", "post_type"))
    const slug = String(pick(item, "slug", "slug_name") ?? "");
    const target = mapToShopifyPath(resource, slug);

    if (target) {
      rows.push([path, target]);
    }
  }

  return toCsv(headers, rows);
}

/**
 * Extract the path component from a full URL or return as-is if already a path.
 */
function extractUrlPath(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname || "/";
  } catch {
    // Not a full URL — treat as path
    return url.startsWith("/") ? url : "/" + url;
  }
}

/**
 * Map a WordPress resource type + slug to a Shopify path.
 */
function mapToShopifyPath(resource: string, slug: string): string | null {
  if (!slug) return null;

  const r = String(resource).toLowerCase();
  const handle = toHandle(slug, slug);

  switch (r) {
    case "product":
    case "products":
      return "/products/" + handle;
    case "page":
    case "pages":
      return "/pages/" + handle;
    case "post":
    case "posts":
    case "article":
    case "articles":
      return "/blogs/news/" + handle;
    case "category":
    case "categories":
      return "/collections/" + handle;
    default:
      // Unknown resource — return as-is under /pages/
      return "/pages/" + handle;
  }
}






