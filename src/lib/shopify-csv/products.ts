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
import {
  normalizeProduct,
  validateNormalizedProduct,
  type ProductValidationIssue,
} from "../migration-products";

/**
 * Inventory mapping rules for WooCommerce → Shopify CSV.
 *
 * Precedence:
 *   1. Variant-level `manage_stock` is authoritative when explicitly set.
 *   2. Falls back to parent-level `manage_stock` when variant does not manage.
 *
 * Never duplicate a shared parent quantity across every variation — the parent
 * quantity is placed only on the first variant row so Shopify does not inflate
 * total inventory by N×.
 *
 * Never invent a quantity when the source does not provide one. Missing/null
 * quantities are left empty (Shopify treats blank as "do not track" for that
 * variant row).
 *
 * Shopify requires a numeric quantity for every tracked variant. For parent-
 * managed variable products, non-first variants receive quantity 0 rather than
 * a blank value, so every tracked row has a valid numeric quantity. This is a
 * conservative fallback that prevents overselling but causes non-first
 * variants to appear out of stock until inventory is configured.
 *
 * `stock_status` (`instock` | `outofstock` | `onbackorder`) is mapped
 * deliberately rather than assuming a missing quantity means zero.
 */
interface InventoryMapping {
  tracker: string;
  qty: string;
  policy: string;
}

function mapVariantInventory(
  variant: Record<string, unknown>,
  parent: Record<string, unknown>,
  isFirstVariant: boolean,
): InventoryMapping {
  // WooCommerce variation `manage_stock` can be:
  //   true   → variation manages its own stock
  //   false  → variation does NOT independently manage stock
  //   "parent" → inherits parent's stock-management setting and quantity
  //   missing/undefined → fall back to parent (not treated as explicit false)
  const variantManageStockRaw = variant.manage_stock;
  const variantManageStock =
    variantManageStockRaw === true
      ? true
      : variantManageStockRaw === false
        ? false
        : variantManageStockRaw === "parent"
          ? "parent"
          : null;

  const parentManageStock = parent.manage_stock === true;
  const parentStockQty = pick(
    parent,
    "stock_quantity",
    "stockQuantity",
    "stock_qty",
    "stock",
    "quantity",
    "qty",
  );
  const parentStockQtyValid =
    parentStockQty !== undefined &&
    parentStockQty !== null &&
    parentStockQty !== "" &&
    Number.isFinite(Number(parentStockQty));
  const variantStockQty = pick(
    variant,
    "stock_quantity",
    "stockQuantity",
    "stock_qty",
    "stock",
    "quantity",
    "qty",
  );
  const parentStockStatus = pick(parent, "stock_status") ?? "";
  const variantStockStatus = pick(variant, "stock_status") ?? "";
  const effectiveStockStatus =
    variantStockStatus || parentStockStatus || "";

  let trackInventory = false;
  let effectiveQty: unknown = undefined;

  if (variantManageStock === true) {
    // Variant explicitly manages its own stock.
    trackInventory = true;
    effectiveQty = variantStockQty;
  } else if (variantManageStock === false) {
    // Variant explicitly does NOT manage stock — do not track,
    // even if parent manages stock. Variant-level false is authoritative.
    trackInventory = false;
    effectiveQty = undefined;
  } else if (variantManageStock === "parent") {
    // Inherit parent's stock-management setting and quantity.
    // Do not track when the parent quantity is missing — Shopify requires a
    // numeric qty for every tracked variant.
    if (parentManageStock && parentStockQtyValid) {
      trackInventory = true;
      effectiveQty = isFirstVariant ? parentStockQty : 0;
    }
    // else: parent does not manage, or qty is missing → don't track.
  } else {
    // variant.manage_stock is missing/undefined → fall back to parent.
    if (parentManageStock && parentStockQtyValid) {
      trackInventory = true;
      effectiveQty = isFirstVariant ? parentStockQty : 0;
    }
    // else: parent does not manage, or qty is missing → don't track.
  }

  // Only populate Variant Inventory Policy when inventory tracking is enabled.
  let policy = "";
  if (trackInventory) {
    const status = String(effectiveStockStatus).toLowerCase();
    if (status === "onbackorder") {
      policy = "continue";
    } else if (status === "outofstock" || status === "instock") {
      policy = "deny";
    }
  }

  let qtyStr = "";
  if (effectiveQty !== undefined && effectiveQty !== null && effectiveQty !== "") {
    const num = Number(effectiveQty);
    if (Number.isFinite(num)) {
      qtyStr = String(num);
    }
  }

  return {
    tracker: trackInventory ? "shopify" : "",
    qty: qtyStr,
    policy,
  };
}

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
    // Server-side validation: products with missing/invalid parent-managed
    // inventory must never reach Shopify as untracked. Normalise and validate
    // each product before generating CSV rows.
    const normalized = normalizeProduct(item);
    const validation = validateNormalizedProduct(normalized);
    const hasMissingQtyError = validation.issues.some(
      (issue: ProductValidationIssue) =>
        issue.code === "PARENT_MANAGED_INVENTORY_QUANTITY_MISSING" &&
        issue.severity === "error",
    );
    if (hasMissingQtyError) {
      throw new Error(
        `Product "${normalized.title}" (ID: ${normalized.sourceId}) has missing or invalid parent-managed inventory quantity. Correct the stock quantity in WooCommerce and retry.`,
      );
    }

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
    // Detect incomplete variation data: the ingestion layer marks products
    // with `variation_fetch_errors` when some variations could not be fetched.
    // We surface this in the CSV so merchants never silently receive
    // incomplete product data.
    const hasVariationErrors = Array.isArray(item.variation_fetch_errors)
      && item.variation_fetch_errors.length > 0;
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
        (() => {
          const inv = mapVariantInventory(variant, item, vi === 0);
          return inv.tracker;
        })(),
        (() => {
          const inv = mapVariantInventory(variant, item, vi === 0);
          return inv.qty;
        })(),
        (() => {
          const inv = mapVariantInventory(variant, item, vi === 0);
          return inv.policy;
        })(),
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
        if (hasVariationErrors) {
          const failedIds = (item.variation_fetch_errors as number[]).join(
            ", ",
          );
          const warning = `[Migration Master] Incomplete variation data: ${failedIds} variation(s) could not be fetched from WooCommerce.`;
          const seoDescPos = headers.indexOf("SEO Description");
          if (seoDescPos >= 0) {
            const existing = String(row[seoDescPos] ?? "");
            row[seoDescPos] = existing
              ? `${existing} ${warning}`
              : warning;
          }
        }
      }
      rows.push(row);
    }
    if (variants.length === 0) {
      // Product with no variations — map inventory at the product level.
      const inv = mapVariantInventory({}, item, true);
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
        inv.tracker,
        inv.qty,
        inv.policy,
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
