/**
 * Every resource direct import can write into Shopify, and everything the rest of
 * the feature needs to know about it.
 *
 * The connector already dispatches on a resource string. This is the SaaS half
 * of that contract: one table says where a resource is read from, how it is
 * normalised and validated, what it costs, and what the status card shows. Every
 * consumer — the import route, the preflight route, the panel, the credit
 * preview — reads from here, so adding a resource cannot leave one of them still
 * assuming products.
 */

/** Where a resource's source records come from. */
export type ImportSource = "woo" | "wp";

export type ImportResourceKey =
  | "products"
  | "pages"
  | "articles"
  | "collections"
  | "customers"
  | "coupons"
  | "orders";

export type ImportResourceConfig = {
  key: ImportResourceKey;
  /** Merchant-facing name, used in headings and messages. */
  label: string;
  /** Plural, for "Select at least one ___". */
  labelPlural: string;
  /** One line describing what the merchant is about to do. */
  blurb: string;
  source: ImportSource;
  /**
   * The WooCommerce REST collection, or the plugin path. Only read for the
   * matching `source`.
   */
  wooPath?: string;
  pluginPath?: string;
  /**
   * The scope credits are charged against. This is the same string the CSV
   * export bills under for the same resource, which is what makes a user pay
   * once whether they export a file or write straight into Shopify.
   */
  creditScope: string;
  /** Sub-steps rendered on the status card, in order. */
  stages: string[];
  /**
   * Whether the resource needs an active inventory location before it can run.
   * Only products carry stock, so only products can be blocked on it.
   */
  requiresLocation: boolean;
  /**
   * Whether the resource needs a target blog chosen by the merchant. Articles
   * always live in a blog and there is no safe default, so this is a hard
   * requirement rather than a default.
   */
  requiresBlog: boolean;
  /** Whether the source records carry images the status card should count. */
  tracksImages: boolean;
  /**
   * Whether the resource has a public URL on the old site that a visitor would
   * have used, and so can have a redirect created for it.
   *
   * Only content that had a page on the old site qualifies. Collections,
   * customers, coupons and orders never had one a visitor could reach, so
   * there is nothing to redirect.
   */
  supportsRedirects: boolean;
  /** How many items the SaaS may post per import request. */
  maxPerImport: number;
};

/**
 * Credit namespaces must match the CSV export's, or a user pays twice for one
 * set of records: once to download a file, again to write them into Shopify.
 * `articles` therefore bills as `posts` and `collections` as `categories`,
 * because that is what the export pipeline records for the same WordPress data.
 * `pages` matches its own key for the same reason. The CSV export does not
 * support customers, coupons or orders in this direction at all, so those use
 * their own key with nothing to collide with.
 */
const RESOURCE_LIST: ImportResourceConfig[] = [
  {
    key: "products",
    label: "Product",
    labelPlural: "products",
    blurb:
      "Validate your products and import them straight into your Shopify store.",
    source: "woo",
    wooPath: "products",
    creditScope: "products",
    stages: ["PRODUCT", "MEDIA", "VARIANTS", "COLLECTIONS", "DONE"],
    requiresLocation: true,
    requiresBlog: false,
    tracksImages: true,
    supportsRedirects: true,
    maxPerImport: 500,
  },
  {
    key: "pages",
    label: "Page",
    labelPlural: "pages",
    blurb:
      "Validate your WordPress pages and import them into your Shopify store.",
    source: "wp",
    pluginPath: "pages",
    creditScope: "pages",
    stages: ["PAGE", "DONE"],
    requiresLocation: false,
    requiresBlog: false,
    tracksImages: false,
    supportsRedirects: true,
    maxPerImport: 500,
  },
  {
    key: "articles",
    label: "Post",
    labelPlural: "posts",
    blurb:
      "Choose a Shopify blog, then validate and import your WordPress posts into it.",
    source: "wp",
    pluginPath: "posts",
    creditScope: "posts",
    stages: ["ARTICLE", "DONE"],
    requiresLocation: false,
    requiresBlog: true,
    tracksImages: false,
    supportsRedirects: true,
    maxPerImport: 500,
  },
  {
    key: "collections",
    label: "Category",
    labelPlural: "categories",
    blurb:
      "Validate your WordPress categories and import them as Shopify collections.",
    source: "wp",
    pluginPath: "terms",
    creditScope: "categories",
    stages: ["COLLECTION", "DONE"],
    requiresLocation: false,
    requiresBlog: false,
    tracksImages: false,
    supportsRedirects: false,
    maxPerImport: 500,
  },
  {
    key: "customers",
    label: "Customer",
    labelPlural: "customers",
    blurb:
      "Import your WooCommerce customers into Shopify. Addresses are not copied.",
    source: "woo",
    wooPath: "customers",
    creditScope: "customers",
    stages: ["CUSTOMER", "DONE"],
    requiresLocation: false,
    requiresBlog: false,
    tracksImages: false,
    supportsRedirects: false,
    // Customers are PII and each one is a real record on the store, so a smaller
    // ceiling than content makes an accidental bulk import easier to stop.
    maxPerImport: 200,
  },
  {
    key: "coupons",
    label: "Coupon",
    labelPlural: "coupons",
    blurb: "Import your WooCommerce discount codes as Shopify discount codes.",
    source: "woo",
    wooPath: "coupons",
    creditScope: "coupons",
    stages: ["DISCOUNT", "DONE"],
    requiresLocation: false,
    requiresBlog: false,
    tracksImages: false,
    supportsRedirects: false,
    maxPerImport: 500,
  },
  {
    key: "orders",
    label: "Order",
    labelPlural: "orders",
    blurb:
      "Import historical orders as completed draft orders. Shopify cannot preserve the original order date or payment gateway, and stock is decremented today.",
    source: "woo",
    wooPath: "orders",
    creditScope: "orders",
    stages: ["ORDER", "DONE"],
    requiresLocation: false,
    requiresBlog: false,
    tracksImages: false,
    supportsRedirects: false,
    // Orders are the most expensive record to write and cannot be undone in
    // Shopify once completed, so the ceiling is deliberately tight.
    maxPerImport: 100,
  },
];

export const IMPORT_RESOURCES = RESOURCE_LIST;

const BY_KEY = new Map(RESOURCE_LIST.map((entry) => [entry.key, entry]));

/**
 * The export screen's resource keys mapped onto direct-import resources.
 *
 * The two vocabularies mostly agree, but not entirely: WordPress posts are
 * imported as Shopify *articles*, and WordPress categories as Shopify
 * *collections*. Getting this wrong would offer the wrong tab for a resource
 * and post to a writer that does not exist, so the mapping is explicit.
 */
export const EXPORT_SLUG_TO_IMPORT: Record<string, ImportResourceKey> = {
  PRODUCTS: "products",
  PAGES: "pages",
  POSTS: "articles",
  BLOGS: "articles",
  ARTICLES: "articles",
  CATEGORIES: "collections",
  CUSTOMERS: "customers",
  COUPONS: "coupons",
  ORDERS: "orders",
};

export function getImportResource(
  key: string | null | undefined,
): ImportResourceConfig | null {
  return key ? (BY_KEY.get(key as ImportResourceKey) ?? null) : null;
}

export function importResourceKeys(): ImportResourceKey[] {
  return RESOURCE_LIST.map((entry) => entry.key);
}

/**
 * The credit scope for a resource, falling back to the resource key.
 *
 * Categories import into Shopify *collections*, but the CSV export bills them
 * under `categories`, so they must agree or a user pays twice for one set of
 * terms.
 */
export function creditScopeFor(key: string): string {
  return getImportResource(key)?.creditScope ?? key;
}
