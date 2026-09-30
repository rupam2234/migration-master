import { toHandle } from "./shopify-csv/csv-utils";
import type { SourceUrlRecord } from "./migration-foundation";

export type NormalizedProductImage = {
  sourceUrl: string;
  alt: string;
  position: number;
};
export type NormalizedProductVariantAttribute = { name: string; value: string };
export type NormalizedProductVariant = {
  sourceId: string;
  sku: string;
  barcode: string;
  weight: number | null;
  price: number | null;
  compareAtPrice: number | null;
  stockQuantity: number | null;
  manageStock: boolean;
  attributes: NormalizedProductVariantAttribute[];
  image: NormalizedProductImage | null;
};
export type NormalizedProduct = {
  sourceId: string;
  title: string;
  handle: string;
  sku: string;
  sourceUrl: string;
  description: string;
  shortDescription: string;
  status: "active" | "draft" | "archived";
  vendor: string;
  productType: string;
  tags: string[];
  categories: string[];
  price: number | null;
  compareAtPrice: number | null;
  stockQuantity: number | null;
  manageStock: boolean;
  barcode: string;
  weight: number | null;
  weightUnit: string;
  requiresShipping: boolean;
  taxable: boolean;
  taxStatus: string;
  shippingClass: string;
  dimensions: {
    length: number | null;
    width: number | null;
    height: number | null;
  };
  meta: Array<{ key: string; value: string; id: number | null }>;
  images: NormalizedProductImage[];
  variants: NormalizedProductVariant[];
  variationDetailsUnavailable?: boolean;
  seo: { title: string; description: string };
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown) => String(value ?? "").trim();
const numberOrNull = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const names = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((entry) => text(asRecord(entry).name ?? entry)).filter(Boolean)
    : text(value)
      ? [text(value)]
      : [];

function normalizeImage(
  value: unknown,
  position: number,
): NormalizedProductImage | null {
  const image = asRecord(value);
  const sourceUrl = text(image.src ?? image.url);
  return sourceUrl ? { sourceUrl, alt: text(image.alt), position } : null;
}

function normalizeVariant(
  value: unknown,
  index: number,
): NormalizedProductVariant {
  const variant = asRecord(value);
  const attributes = Array.isArray(variant.attributes)
    ? variant.attributes
        .map((attribute) => ({
          name: text(asRecord(attribute).name),
          value: text(asRecord(attribute).option),
        }))
        .filter((attribute) => attribute.name && attribute.value)
    : [];
  return {
    sourceId: text(variant.id ?? `variant-${index}`),
    sku: text(variant.sku),
    barcode: text(variant.barcode ?? variant.sku),
    weight: numberOrNull(variant.weight),
    price: numberOrNull(variant.price ?? variant.regular_price),
    compareAtPrice: numberOrNull(variant.compare_at_price),
    stockQuantity: numberOrNull(variant.stock_quantity),
    manageStock: variant.manage_stock === true,
    attributes,
    image: normalizeImage(variant.image, index),
  };
}

export function normalizeProduct(value: unknown): NormalizedProduct {
  const product = asRecord(value);
  const images = (Array.isArray(product.images) ? product.images : [])
    .map(normalizeImage)
    .filter((image): image is NormalizedProductImage => image !== null)
    .map((image, index) => ({ ...image, position: index }));
  const featured = normalizeImage(product.featured_image, 0);
  const metaMap = new Map(
    (Array.isArray(product.meta_data) ? product.meta_data : []).map((entry) => [
      text(asRecord(entry).key),
      text(asRecord(entry).value),
    ]),
  );
  const statusValue = text(product.status).toLowerCase();
  const rawVariations = Array.isArray(product.variations)
    ? product.variations
    : [];
  const variations = rawVariations
    .filter((entry) => Object.keys(asRecord(entry)).length > 0)
    .map(normalizeVariant);
  return {
    sourceId: text(product.id ?? product.ID),
    title: text(product.name ?? product.title),
    handle: toHandle(product.slug ?? product.handle ?? product.name, "product"),
    sku: text(product.sku),
    sourceUrl: text(product.permalink),
    description: text(
      product.description ?? product.body_html ?? product.content,
    ),
    shortDescription: text(product.short_description),
    status:
      statusValue === "publish" || statusValue === "published"
        ? "active"
        : statusValue === "trash"
          ? "archived"
          : "draft",
    vendor: text(product.vendor ?? product.shop),
    productType: text(product.type ?? product.product_type),
    tags: names(product.tags),
    categories: names(product.categories),
    price: numberOrNull(product.price ?? product.regular_price),
    compareAtPrice: numberOrNull(
      product.compare_at_price ?? product.sale_price,
    ),
    stockQuantity: numberOrNull(product.stock_quantity ?? product.qty),
    manageStock: product.manage_stock === true,
    barcode: text(product.barcode ?? product.sku),
    weight: numberOrNull(product.weight),
    weightUnit: text(product.weight_unit ?? "kg"),
    requiresShipping:
      product.requires_shipping === undefined
        ? true
        : product.requires_shipping === true,
    taxable: product.taxable === true,
    taxStatus: text(product.tax_status ?? "taxable"),
    shippingClass: text(product.shipping_class),
    dimensions: {
      length: numberOrNull(asRecord(product.dimensions).length),
      width: numberOrNull(asRecord(product.dimensions).width),
      height: numberOrNull(asRecord(product.dimensions).height),
    },
    meta: (Array.isArray(product.meta_data) ? product.meta_data : [])
      .map((entry) => ({
        id: numberOrNull(asRecord(entry).id),
        key: text(asRecord(entry).key),
        value: text(asRecord(entry).value),
      }))
      .filter((entry) => entry.key && !entry.key.startsWith("_")),
    images: images.length ? images : featured ? [featured] : [],
    variants: variations,
    variationDetailsUnavailable:
      rawVariations.length > 0 && variations.length === 0,
    seo: {
      title: text(
        product.seo_title ??
          metaMap.get("_yoast_wpseo_title") ??
          metaMap.get("_rank_math_title"),
      ),
      description: text(
        product.seo_description ??
          metaMap.get("_yoast_wpseo_metadesc") ??
          metaMap.get("_rank_math_description"),
      ),
    },
  };
}

export type ProductValidationIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
};
export type ProductPreflightResult = {
  valid: boolean;
  issues: ProductValidationIssue[];
};

export function validateNormalizedProduct(
  product: NormalizedProduct,
): ProductPreflightResult {
  const issues: ProductValidationIssue[] = [];
  const add = (
    severity: ProductValidationIssue["severity"],
    code: string,
    message: string,
  ) => issues.push({ severity, code, message });
  if (!product.sourceId)
    add("error", "MISSING_SOURCE_ID", "Product has no source ID");
  if (!product.title) add("error", "MISSING_TITLE", "Product has no title");
  if (!product.handle)
    add("error", "MISSING_HANDLE", "Product has no usable handle");
  if (product.price === null)
    add("warning", "MISSING_PRICE", "Product has no numeric price");
  if (
    product.compareAtPrice !== null &&
    product.price !== null &&
    product.compareAtPrice < product.price
  )
    add(
      "warning",
      "LOW_COMPARE_AT_PRICE",
      "Compare-at price is lower than the selling price",
    );
  if (product.variants.length > 2048)
    add(
      "error",
      "VARIANT_LIMIT",
      "Product exceeds Shopify's 2,048 variant limit",
    );
  if (product.variationDetailsUnavailable)
    add(
      "warning",
      "VARIATION_DETAILS_UNAVAILABLE",
      "WooCommerce returned variation IDs without variation details; import will use the parent product's default variant",
    );
  const variantSkus = product.variants
    .map((variant) => variant.sku)
    .filter(Boolean);
  if (new Set(variantSkus).size !== variantSkus.length)
    add("error", "DUPLICATE_SKU", "Product has duplicate variant SKUs");
  const optionNames = product.variants.map((variant) =>
    variant.attributes
      .map((attribute) => attribute.name)
      .sort()
      .join("|"),
  );
  if (product.variants.length > 0 && new Set(optionNames).size !== 1)
    add(
      "error",
      "INCONSISTENT_OPTIONS",
      "Variants must use the same option names and combination shape",
    );
  if (
    product.variants.some(
      (variant) =>
        new Set(variant.attributes.map((attribute) => attribute.name)).size !==
        variant.attributes.length,
    )
  )
    add(
      "error",
      "DUPLICATE_OPTION",
      "A variant contains duplicate option names",
    );
  for (const variant of product.variants) {
    if (
      variant.stockQuantity !== null &&
      (!Number.isInteger(variant.stockQuantity) || variant.stockQuantity < 0)
    )
      add(
        "error",
        "INVALID_STOCK",
        "Variant inventory quantity must be a non-negative integer",
      );
  }
  if (product.variants.some((variant) => variant.price === null))
    add(
      "warning",
      "VARIANT_PRICE_MISSING",
      "One or more variants have no numeric price",
    );
  if (product.images.some((image) => !/^https?:\/\//i.test(image.sourceUrl)))
    add(
      "warning",
      "IMAGE_URL_INVALID",
      "One or more image URLs are not public HTTP URLs",
    );
  if (!product.sourceUrl)
    add(
      "warning",
      "MISSING_SOURCE_URL",
      "Product has no source URL for redirect mapping",
    );
  if (!product.seo.title)
    add("warning", "MISSING_SEO_TITLE", "Product has no SEO title");
  if (!product.seo.description)
    add("warning", "MISSING_SEO_DESCRIPTION", "Product has no SEO description");
  return { valid: !issues.some((issue) => issue.severity === "error"), issues };
}

export function productToSourceUrl(
  product: NormalizedProduct,
): SourceUrlRecord {
  const path = (() => {
    try {
      return new URL(product.sourceUrl).pathname;
    } catch {
      return "";
    }
  })();
  return {
    sourceId: product.sourceId,
    resource: "product",
    url: product.sourceUrl,
    path,
    slug: product.handle,
    modifiedAt: null,
  };
}
