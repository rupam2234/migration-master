import {
  isPublished,
  pick,
  readRendered,
  stripHtml,
  stripImageProxy,
  toCsv,
  toHandle,
  toTagList,
} from "./csv-utils";
import {
  collectMetafieldHeaders,
  metafieldColumns,
  seoColumns,
} from "./metafields";

/**
 * WordPress pages → Shopify online-store pages CSV.
 *
 * Shopify has no native pages importer, so this emits the de-facto standard
 * Matrixify/Excelify "Pages" format. Mirrors the connector's `pageWriter`: the
 * handle is preserved so old URLs keep resolving.
 */
export function pagesCsv(items: Array<Record<string, unknown>>): string {
  const headers = [
    "Handle",
    "Title",
    "Body HTML",
    "Author",
    "Tags",
    "Published",
    "Published At",
    "Summary HTML",
    "Image Src",
    "SEO Title",
    "SEO Description",
    ...collectMetafieldHeaders(items),
  ];

  const rows: unknown[][] = [];

  for (const item of items) {
    const body = readRendered(item, "content") || readRendered(item, "body");
    const summary = stripHtml(readRendered(item, "excerpt") || body).slice(
      0,
      300,
    );

    const row: unknown[] = [
      toHandle(pick(item, "slug", "handle", "title"), "page"),
      readRendered(item, "title"),
      body,
      String(pick(item, "author_name", "author") ?? ""),
      toTagList(pick(item, "tags", "categories") ?? []),
      isPublished(item, "status") ? "TRUE" : "FALSE",
      String(pick(item, "date", "date_gmt", "published_at") ?? ""),
      summary,
      stripImageProxy(
        String(pick(item, "featured_image", "featured_media_url") ?? ""),
      ),
    ];

    const extras = [...seoColumns(item), ...metafieldColumns(item)];
    const hasSeoColumns = extras.some((e) => e.column.startsWith("SEO "));
    for (const extra of extras) {
      if (hasSeoColumns && extra.column.startsWith("Metafield: seo.")) continue;
      const position = headers.indexOf(extra.column);
      if (position >= 0) row[position] = extra.value;
    }

    rows.push(row);
  }

  return toCsv(headers, rows);
}
