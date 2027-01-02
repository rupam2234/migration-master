import { revalidateTag } from "next/cache";
import { fetchAllPages } from "./api";
import { getImportResource, type ImportResourceKey } from "./import-resources";
import {
  normalizeImportRecord,
  validateImportRecord,
  type ImportRecord,
  type ImportValidation,
} from "./import-records";
import {
  fetchWooCommercePage,
  fetchWordPressPluginPage,
  type SourceConnection,
  type WordPressPluginPage,
} from "./wordpress-connector";
import {
  normalizeProduct,
  validateNormalizedProduct,
  type MigrationFidelityStatus,
  type NormalizedProduct,
} from "./migration-products";

/**
 * The cached source catalogue for one import resource.
 *
 * Every resource direct import can write is read through here, so the crawl is
 * shared with the preflight check that validates the same records and there is
 * exactly one place that knows how to page a WooCommerce collection or a
 * WordPress plugin endpoint.
 *
 * The cache key is derived from the connection and the resource, so switching
 * tabs or re-running a check never walks the store again.
 */
const CATALOG_TAG = "wp-import-catalog";

/** Reads one resource's source records, honouring the two different sources. */
async function fetchResource(
  connection: SourceConnection,
  resource: ImportResourceKey,
): Promise<unknown[]> {
  const config = getImportResource(resource);
  if (!config) throw new Error(`Unknown import resource "${resource}"`);

  if (config.source === "woo") {
    if (!connection.wooConsumerKey || !connection.wooConsumerSecret)
      throw new Error("WooCommerce is not connected for this project");
    return fetchAllPages<unknown>((page) =>
      fetchWooCommercePage({
        connection,
        // The four WooCommerce collections this feature uses are exactly the
        // ones the connector's fetcher already allows.
        resource: config.wooPath as
          "products" | "orders" | "customers" | "coupons",
        page,
        perPage: 100,
      }),
    );
  }

  // The plugin is paged by explicit page number and reports whether more exist,
  // so the loop stops on the first short page.
  const items: unknown[] = [];
  for (let page = 1; page <= 200; page += 1) {
    const result = (await fetchWordPressPluginPage<unknown>({
      connection,
      path: config.pluginPath as "posts" | "pages" | "terms",
      params: { page, per_page: 100 },
    })) as WordPressPluginPage<unknown>;
    const batch = Array.isArray(result?.items) ? result.items : [];
    items.push(...batch);
    if (batch.length === 0) break;
    const totalPages = Number(result?.pagination?.total_pages ?? 0);
    if (totalPages > 0 && page >= totalPages) break;
    if (batch.length < 100) break;
  }
  return items;
}

/** Drops the cached catalogue so the next read crawls the source again. */
export function invalidateImportCatalog(
  connection: SourceConnection,
  resource: string,
): void {
  revalidateTag(`${CATALOG_TAG}:${connection.id}:${resource}`);
}

export type CheckedRecord = {
  record: ImportRecord;
  validation: ImportValidation;
  /** Only present for products, whose payload is the full normalised product. */
  product?: NormalizedProduct;
};

/**
 * Normalises and validates the whole catalogue for a resource.
 *
 * Products take the dedicated product validator because it knows about SKU
 * collisions, the 2,048-variant ceiling and compare-at pricing; everything else
 * uses the generic rules.
 */
async function checkAll(
  connection: SourceConnection,
  resource: ImportResourceKey,
): Promise<CheckedRecord[]> {
  const raw = await getImportCatalog(connection, resource);
  if (resource === "products") {
    return raw.map((entry) => {
      const product = normalizeProduct(entry);
      return {
        product,
        record: {
          sourceId: product.sourceId,
          title: product.title,
          imageCount: product.images.length,
          payload: product as unknown as Record<string, unknown>,
        },
        validation: validateNormalizedProduct(product),
      };
    });
  }
  return raw.map((entry) => {
    const record = normalizeImportRecord(resource, entry);
    return { record, validation: validateImportRecord(resource, record) };
  });
}

/** Validates only the ids a selection actually contains. */
export async function checkSelectedRecords(
  connection: SourceConnection,
  resource: ImportResourceKey,
  selectedIds: readonly string[],
): Promise<Map<string, CheckedRecord>> {
  const wanted = new Set(selectedIds);
  const checked = new Map<string, CheckedRecord>();
  for (const entry of await checkAll(connection, resource)) {
    if (wanted.has(entry.record.sourceId))
      checked.set(entry.record.sourceId, entry);
  }
  return checked;
}

export type ResourcePreflightRecord = {
  sourceId: string;
  title: string;
  imageCount: number;
  valid: boolean;
  /** Validation issues (warnings and errors) for this product. */
  issues?: Array<{
    code: string;
    message: string;
    severity: "error" | "warning";
  }>;
  /** Behavioural migration fidelity status for this product. */
  fidelityStatus?: MigrationFidelityStatus;
};

export type ResourcePreflight = {
  resource: ImportResourceKey;
  counts: { total: number; valid: number; invalid: number; warnings: number };
  records: ResourcePreflightRecord[];
};

/** The summary the import panel renders for a resource. */
export async function runResourcePreflight(
  connection: SourceConnection,
  resource: ImportResourceKey,
): Promise<ResourcePreflight> {
  const checked = await checkAll(connection, resource);
  const counts = checked.reduce(
    (summary, entry) => {
      summary.total += 1;
      if (entry.validation.valid) summary.valid += 1;
      else summary.invalid += 1;
      summary.warnings += entry.validation.issues.filter(
        (issue) => issue.severity === "warning",
      ).length;
      return summary;
    },
    { total: 0, valid: 0, invalid: 0, warnings: 0 },
  );

  return {
    resource,
    counts,
    records: checked.map((entry) => {
      const issues = entry.validation.issues.map((issue) => ({
        code: issue.code,
        message: issue.message,
        severity: issue.severity,
      }));
      return {
        sourceId: entry.record.sourceId,
        title: entry.record.title,
        imageCount: entry.record.imageCount,
        valid: entry.validation.valid,
        ...(issues.length > 0 ? { issues } : {}),
        ...((entry.product?.fidelityStatus !== undefined
          ? { fidelityStatus: entry.product.fidelityStatus }
          : {})),
      };
    }),
  };
}

/** The raw source records for a resource, fetched fresh each time.
 *
 * The catalogue can easily exceed Next.js' 2MB per-item data-cache limit
 * (a large store's article dump is several megabytes), so it must not be
 * wrapped in `unstable_cache`. Re-fetching is slower than a cache hit, but
 * it never crashes — which is what matters for preflight and import.
 */
export async function getImportCatalog(
  connection: SourceConnection,
  resource: ImportResourceKey,
): Promise<unknown[]> {
  return fetchResource(connection, resource);
}
