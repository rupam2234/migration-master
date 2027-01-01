import {
  isPublished,
  pick,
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

export function productsCsv(items: Array<Record<string, unknown>>): string {
  const metaHeaders = collectMetafieldHeaders(items);
  const headers = [
    "Handle",
    "Title",
    "Body (HTML)",
    "Vendor",
    "Product Category",
    "Type",
    "Tags",
    "Published",
    "Status",
    "Option1 Name",
    "Option1 Value",
    "Option2 Name",
    "Option2 Value",
    "Option3 Name",
    "Option3 Value",
    "Variant SKU",
    "Variant Grams",
    "Variant Weight Unit",
    "Variant Inventory Tracker",
    "Variant Inventory Qty",
    "Variant Inventory Policy",
    "Variant Fulfillment Service",
    "Variant Price",
    "Variant Compare At Price",
    "Variant Requires Shipping",
    "Variant Taxable",
    "Variant Barcode",
    "Image Src",
    "Image Alt Text",
    "Gift Card",
    "SEO Title",
    "SEO Description",
    ...metaHeaders,
  ];
  const rows: unknown[][] = [];
  for (const item of items) {
    const handle = toHandle(
      pick(item, "handle", "slug", "name", "title"),
      "product",
    );
    const title = String(pick(item, "title", "name") ?? "");
    const body = String(
      pick(item, "body_html", "description", "content", "body") ?? "",
    );
    const tags = toTagList([
      ...asNameList(item.tags),
      ...asNameList(item.categories),
    ]);
    const published = isPublished(item, "status", "published");
    const metafields = metafieldColumns(item);
    const seo = seoColumns(item);
    const images = collectProductImages(item);
    // Skip non-object entries (e.g. numeric variation ids left over when the
    // ingestion couldn't expand any detail). Without this, ids become garbage
    // rows with empty stock instead of a single honest parent row.
    const rawVariants = Array.isArray(item.variations)
      ? item.variations
      : Array.isArray(item.variants)
        ? item.variants
        : [{}];
    const variants = rawVariants
      .slice(0, 100)
      .filter(
        (variant): variant is Record<string, unknown> =>
          variant !== null &&
          typeof variant === "object" &&
          !Array.isArray(variant) &&
          Object.keys(variant).length > 0,
      );
    const optionNames: string[] = [];
    for (const variant of variants) {
      const attrs = Array.isArray(variant.attributes) ? variant.attributes : [];
      for (const attr of attrs) {
        const name = String(pick(attr, "name", "attribute_name") ?? "").trim();
        if (name && !optionNames.includes(name)) {
          optionNames.push(name);
          if (optionNames.length >= 3) break;
        }
      }
      if (optionNames.length >= 3) break;
    }
    if (optionNames.length === 0) optionNames.push("Title");
    for (let vi = 0; vi < variants.length; vi++) {
      const variant = variants[vi];
      const variantAttrs: Record<string, string> = {};
      const attrs = Array.isArray(variant.attributes) ? variant.attributes : [];
      for (const attr of attrs) {
        const name = String(pick(attr, "name", "attribute_name") ?? "").trim();
        const value = String(pick(attr, "value", "option") ?? "").trim();
        if (name) variantAttrs[name] = value;
      }
      const row: unknown[] = [
        handle,
        vi === 0 ? title : "",
        vi === 0 ? body : "",
        vi === 0 ? String(pick(item, "vendor", "shop") ?? "") : "",
        vi === 0 ? "" : "",
        vi === 0 ? String(asNameList(item.categories).join(", ")) : "",
        vi === 0 ? tags : "",
        vi === 0 ? (published ? "TRUE" : "FALSE") : "",
        vi === 0 ? (published ? "active" : "draft") : "",
        vi === 0 ? (optionNames[0] ?? "Title") : "",
        vi === 0 ? (variantAttrs[optionNames[0] ?? ""] ?? "Default Title") : "",
        vi === 0 ? (optionNames[1] ?? "") : "",
        vi === 0 ? (variantAttrs[optionNames[1] ?? ""] ?? "") : "",
        vi === 0 ? (optionNames[2] ?? "") : "",
        vi === 0 ? (variantAttrs[optionNames[2] ?? ""] ?? "") : "",
        String(pick(variant, "sku", "invId") ?? ""),
        String(pick(variant, "weight_g", "weight") ?? "0"),
        pick(item, "weight_unit") ?? "KILOGRAMS",
        (pick(variant, "manage_stock") ?? pick(item, "manage_stock"))
          ? "shopify"
          : "",
        String(
          pick(
            variant,
            "stock_quantity",
            "stockQuantity",
            "stock_qty",
            "stock",
            "quantity",
            "qty",
          ) ??
            pick(
              item,
              "stock_quantity",
              "stockQuantity",
              "stock_qty",
              "stock",
              "quantity",
              "qty",
            ) ??
            "",
        ),
        (pick(variant, "manage_stock") ?? pick(item, "manage_stock"))
          ? "deny"
          : "",
        "manual",
        String(pick(variant, "price", "regular_price") ?? "0"),
        String(pick(variant, "compare_at_price", "sale_price") ?? ""),
        "TRUE",
        "TRUE",
        String(pick(variant, "barcode", "invId") ?? ""),
        pick(variant, "image.src", "image.url") ??
          (vi === 0 ? (images[0]?.src ?? "") : ""),
        pick(variant, "image.alt") ?? "",
        "FALSE",
      ];
      if (vi === 0) {
        const extras = [...seo, ...metafields];
        const hasSeoColumns = seo.length > 0;
        for (const { column, value } of extras) {
          if (hasSeoColumns && column.startsWith("Metafield: seo.")) continue;
          const position = headers.indexOf(column);
          if (position >= 0) row[position] = value;
        }
      }
      rows.push(row);
    }
    if (variants.length === 0) {
      const row: unknown[] = [
        handle,
        title,
        body,
        String(pick(item, "vendor", "shop") ?? ""),
        "",
        String(asNameList(item.categories).join(", ")),
        tags,
        published ? "TRUE" : "FALSE",
        published ? "active" : "draft",
        optionNames[0] ?? "Title",
        "Default Title",
        "",
        "",
        "",
        "",
        String(pick(item, "sku", "invId") ?? ""),
        String(pick(item, "weight_g", "weight") ?? "0"),
        pick(item, "weight_unit") ?? "KILOGRAMS",
        pick(item, "manage_stock") ? "shopify" : "",
        String(
          pick(
            item,
            "stock_quantity",
            "stockQuantity",
            "stock_qty",
            "stock",
            "quantity",
            "qty",
          ) ?? "",
        ),
        pick(item, "manage_stock") ? "deny" : "",
        "manual",
        String(pick(item, "price", "regular_price") ?? "0"),
        String(pick(item, "compare_at_price", "sale_price") ?? ""),
        "TRUE",
        "TRUE",
        String(pick(item, "barcode", "invId") ?? ""),
        images[0]?.src ?? "",
        images[0]?.alt ?? "",
        "FALSE",
      ];
      const extras = [...seo, ...metafields];
      const hasSeoColumns = seo.length > 0;
      for (const { column, value } of extras) {
        if (hasSeoColumns && column.startsWith("Metafield: seo.")) continue;
        const position = headers.indexOf(column);
        if (position >= 0) row[position] = value;
      }
      rows.push(row);
    }
  }
  return toCsv(headers, rows);
}
function asNameList(input: unknown): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map((entry) =>
      typeof entry === "object" && entry !== null
        ? String((entry as any).name ?? "")
        : String(entry),
    );
  }
  if (typeof input === "string") {
    return input
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}
function collectProductImages(
  item: Record<string, unknown>,
): Array<{ src: string; alt: string }> {
  const images: Array<{ src: string; alt: string }> = [];
  const push = (src: unknown, alt: unknown = "") => {
    const url = String(src ?? "").trim();
    if (!url) return;
    images.push({ src: stripImageProxy(url), alt: String(alt ?? "") });
  };
  if (Array.isArray(item.images)) {
    for (const image of item.images) {
      if (typeof image === "string") {
        push(image);
      } else if (image && typeof image === "object") {
        push((image as any).src ?? (image as any).url, (image as any).alt);
      }
    }
  }
  if (images.length === 0) push(item.featured_image, item.featured_image_alt);
  return images;
}
