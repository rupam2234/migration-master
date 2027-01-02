/**
 * Single source of truth for the export "[resources]" screen.
 *
 * Previously these values were inlined in the page component. They live here
 * so every hook and presentational component below shares one definition
 * without drifting apart.
 */

export const EXPORT_PAGE_SIZE = 11;

/** Max characters shown per table cell before truncation (full value in title attr). */
export const CELL_TRUNCATE_LENGTH = 60;

/** Records per upload/processing batch — must match the server. */
export const PIPELINE_BATCH_SIZE = 150;

/** Records per snapshot page — must match `SNAPSHOT_PAGE_SIZE` server-side. */
export const SNAPSHOT_PAGE_SIZE = 100;

/**
 * Rows the browser keeps for browsing/selecting. The server holds the full
 * store; the table only needs a working set, so this cap keeps a 50k-record
 * resource from becoming 50k React rows.
 */
export const LOCAL_ROW_LIMIT = 1000;

/** Bounded snapshot-page fan-out — instant feel, polite to the API. */
export const PAGE_FETCH_CONCURRENCY = 5;

export type ExportDirection = "shopify_to_wp" | "wp_to_shopify";

export const MAX_TABLE_COLUMNS = 8;

/** Preferred product fields, in the order merchants need to scan them. */
const PRODUCT_COLUMN_PRIORITY = [
  "id",
  "title",
  "handle",
  "status",
  "vendor",
  "product_type",
  "tags",
  "updated_at",
];

const COLUMN_ALIASES: Record<string, string> = {
  ID: "id",
  Title: "title",
  Name: "name",
  Slug: "slug",
  Handle: "handle",
  Status: "status",
  Vendor: "vendor",
  Type: "type",
  ProductType: "product_type",
  Tags: "tags",
  SKU: "sku",
  Price: "price",
  Stock: "stock",
  UpdatedAt: "updated_at",
  DateModified: "date_modified",
};

export function getDisplayColumns(
  records: any[],
  resourceKey: string,
): string[] {
  const keys = Array.from(
    new Set(records.flatMap((record) => Object.keys(record as object))),
  );
  const canonical = new Map(
    keys.map((key) => [COLUMN_ALIASES[key] ?? key, key]),
  );
  const priority =
    resourceKey === "PRODUCTS"
      ? PRODUCT_COLUMN_PRIORITY
      : [
          "id",
          "name",
          "title",
          "slug",
          "handle",
          "status",
          "updated_at",
          "date_modified",
        ];

  const selected: string[] = [];
  for (const key of priority) {
    const actual = canonical.get(key);
    if (actual && !selected.includes(actual)) selected.push(actual);
  }
  for (const key of keys) {
    if (selected.length >= MAX_TABLE_COLUMNS) break;
    if (!selected.includes(key)) selected.push(key);
  }
  return selected.slice(0, MAX_TABLE_COLUMNS);
}

export type PipelineState = {
  phase: "idle" | "uploading" | "processing" | "downloading" | "error";
  uploaded: number;
  totalBatches: number;
  processed: number;
  error: string | null;
  /**
   * When export is blocked due to validation (e.g. missing inventory quantity),
   * lists every affected product so the merchant can see exactly what needs
   * fixing.
   */
  affectedProducts: Array<{
    sourceId: string;
    title: string;
    message: string;
  }> | null;
  totalAffected: number | null;
  /**
   * The export job id, kept after the run so a support request can name the
   * exact job instead of asking the merchant to describe what happened.
   */
  jobId: string | null;
};

export const IDLE_PIPELINE: PipelineState = {
  phase: "idle",
  uploaded: 0,
  totalBatches: 0,
  processed: 0,
  error: null,
  affectedProducts: null,
  totalAffected: null,
  jobId: null,
};

export type SnapshotMeta = {
  id: string;
  total: number;
  totalPages: number;
  expiresAt: string;
  cached: boolean;
};

export type CheckoutMeta = {
  currency: "USD" | "INR";
  exchangeRate: number;
  freeDownloadsUsed: number;
  freeDownloadsLimit: number;
  eligibleForFree: boolean;
};

export type PaymentData = {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
  shopDomain?: string;
  resource?: string;
  itemIds?: string[];
  free?: boolean;
  couponId?: number | null;
};

/** Selection identity for a record, matching the dashboard's `id` column. */
export function recordId(item: any): string {
  return String(item?.id ?? item?.ID ?? "");
}

export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function truncateCell(text: string): string {
  return text.length > CELL_TRUNCATE_LENGTH
    ? `${text.slice(0, CELL_TRUNCATE_LENGTH)}…`
    : text;
}

/** Human-readable output label per export direction. */
export function outputFormatLabel(direction: ExportDirection): string {
  return direction === "shopify_to_wp"
    ? "WordPress WXR (.xml)"
    : "Shopify import (.csv)";
}

/** CTA label for the generate button. */
export function ctaLabel(direction: ExportDirection, count: number): string {
  const noun = `Record${count !== 1 ? "s" : ""}`;
  return direction === "shopify_to_wp"
    ? `Generate WP Import (${count} ${noun})`
    : `Generate Shopify CSV (${count} ${noun})`;
}

/** Busy copy shown inside the CTA while the pipeline runs. */
export function pipelineBusyLabel(
  pipeline: PipelineState,
  checkingEligibility: boolean,
): string | null {
  if (pipeline.phase === "uploading")
    return `Collecting ${pipeline.uploaded}/${pipeline.totalBatches}`;
  if (pipeline.phase === "processing")
    return `Preparing ${pipeline.processed}/${pipeline.totalBatches}`;
  if (pipeline.phase === "downloading") return "Packaging…";
  if (checkingEligibility && pipeline.phase === "idle")
    return "Checking eligibility…";
  return null;
}
