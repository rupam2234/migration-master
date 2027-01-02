export type WordPressPage = {
  pageNumber: number;
  items: unknown[];
  total: number;
  totalPages: number;
};

export type WordPressPageFetcher = (input: {
  sourceUrl: string;
  sourceToken: string;
  pageNumber: number;
  perPage: number;
}) => Promise<WordPressPage>;

export type WooCommercePage = {
  pageNumber: number;
  items: unknown[];
  total: number;
  totalPages: number;
};

export type WooCommercePageFetcher = (input: {
  sourceUrl: string;
  wooConsumerKey: string;
  wooConsumerSecret: string;
  pageNumber: number;
  perPage: number;
}) => Promise<WooCommercePage>;

export async function fetchWordPressPostsPage(input: {
  sourceUrl: string;
  sourceToken: string;
  pageNumber: number;
  perPage?: number;
  fetchImpl?: typeof fetch;
}): Promise<WordPressPage> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const baseUrl = new URL(input.sourceUrl);
  const url = new URL(
    `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}/wp-json/migration-master/v1/posts`,
  );
  url.searchParams.set("page", String(input.pageNumber));
  url.searchParams.set("per_page", String(input.perPage ?? 50));

  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "X-Migration-Master-Token": input.sourceToken,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new Error(`WordPress source request failed: ${response.status}`);
  }

  const payload = (await response.json()) as {
    items?: unknown;
    pagination?: {
      page?: unknown;
      per_page?: unknown;
      total?: unknown;
      total_pages?: unknown;
    };
  };
  if (!Array.isArray(payload.items)) {
    throw new Error("WordPress source response is invalid");
  }

  const pagination = payload.pagination ?? {};
  return {
    pageNumber: input.pageNumber,
    items: payload.items,
    total: toPositiveInteger(pagination.total, payload.items.length),
    totalPages: toPositiveInteger(pagination.total_pages, 1),
  };
}

export async function fetchWordPressPostsChunk(input: {
  sourceUrl: string;
  sourceToken: string;
  firstPage: number;
  pageCount: number;
  fetchImpl?: typeof fetch;
}): Promise<WordPressPage[]> {
  const pages: WordPressPage[] = [];
  for (let offset = 0; offset < input.pageCount; offset += 1) {
    pages.push(
      await fetchWordPressPostsPage({
        sourceUrl: input.sourceUrl,
        sourceToken: input.sourceToken,
        pageNumber: input.firstPage + offset,
        fetchImpl: input.fetchImpl,
      }),
    );
  }
  return pages;
}

function toPositiveInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export async function fetchWooCommercePage(input: {
  sourceUrl: string;
  wooConsumerKey: string;
  wooConsumerSecret: string;
  pageNumber: number;
  perPage?: number;
  resource: string;
  fetchImpl?: typeof fetch;
}): Promise<WooCommercePage> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const baseUrl = new URL(input.sourceUrl);
  const url = new URL(
    `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}/wp-json/wc/v3/${input.resource}`,
  );
  url.searchParams.set("page", String(input.pageNumber));
  url.searchParams.set("per_page", String(input.perPage ?? 50));

  const basicAuth = btoa(`${input.wooConsumerKey}:${input.wooConsumerSecret}`);

  const response = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${basicAuth}`,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    throw new Error(`WooCommerce source request failed: ${response.status}`);
  }

  const items = (await response.json()) as unknown[];
  const totalPages = Math.max(
    1,
    Number(response.headers.get("X-WP-TotalPages")) || 1,
  );

  if (!Array.isArray(items)) {
    throw new Error("WooCommerce source response is invalid");
  }

  return {
    pageNumber: input.pageNumber,
    items,
    total: items.length,
    totalPages,
  };
}

export async function fetchWooCommerceChunk(input: {
  sourceUrl: string;
  wooConsumerKey: string;
  wooConsumerSecret: string;
  resource: string;
  firstPage: number;
  pageCount: number;
  fetchImpl?: typeof fetch;
}): Promise<WooCommercePage[]> {
  const pages: WooCommercePage[] = [];
  for (let offset = 0; offset < input.pageCount; offset += 1) {
    pages.push(
      await fetchWooCommercePage({
        sourceUrl: input.sourceUrl,
        wooConsumerKey: input.wooConsumerKey,
        wooConsumerSecret: input.wooConsumerSecret,
        resource: input.resource,
        pageNumber: input.firstPage + offset,
        fetchImpl: input.fetchImpl,
      }),
    );
  }
  return pages;
}

const VARIATION_CONCURRENCY = 4;
const VARIATION_TIMEOUT_MS = 15_000;

type WooCommerceItem = Record<string, unknown>;

type VariationExpansionResult = {
  item: WooCommerceItem;
  failedVariationIds: number[];
  complete: boolean;
};

function isRecord(value: unknown): value is WooCommerceItem {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNumericVariationId(value: unknown): boolean {
  if (typeof value === "number") return Number.isInteger(value) && value > 0;
  if (typeof value === "string") return /^[0-9]+$/.test(value.trim());
  return false;
}

/** WooCommerce list payloads carry `variations: [123, 456]` — numeric ids, not objects. */
function variationIdsOf(item: WooCommerceItem): number[] {
  const variations = item.variations ?? item.variants;
  if (!Array.isArray(variations)) return [];
  const ids: number[] = [];
  for (const entry of variations) {
    if (!isNumericVariationId(entry)) continue;
    const id = Number(entry);
    if (Number.isFinite(id) && id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit: number,
): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let index = 0;
  const workers = Array.from(
    { length: Math.min(limit, tasks.length) },
    async () => {
      for (;;) {
        const current = index;
        index += 1;
        if (current >= tasks.length) return;
        results[current] = await tasks[current]();
      }
    },
  );
  await Promise.all(workers);
  return results;
}

/**
 * WooCommerce product payloads only carry variation ids. Shopify import needs
 * the full variation objects (stock, SKU, weight, price, attributes), so fetch
 * each id once and replace the numeric list with the full objects.
 *
 * When a variation fetch fails, the product is annotated with
 * `variation_fetch_errors` listing the failed variation IDs, and the original
 * numeric ids are preserved so downstream validation and export can flag the
 * gap instead of importing 0 stock silently.
 */
export async function expandWooCommerceProductVariations(input: {
  items: unknown[];
  sourceUrl: string;
  wooConsumerKey: string;
  wooConsumerSecret: string;
  fetchImpl?: typeof fetch;
}): Promise<unknown[]> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const baseUrl = new URL(input.sourceUrl);
  const apiOrigin = `${baseUrl.origin}${baseUrl.pathname.replace(/\/+$/, "")}`;
  const basicAuth = btoa(`${input.wooConsumerKey}:${input.wooConsumerSecret}`);

  const targets = input.items
    .filter(isRecord)
    .filter((item) => {
      const id = item.id ?? item.ID;
      return id !== undefined && id !== null && variationIdsOf(item).length > 0;
    })
    .map((item) => ({ item, ids: variationIdsOf(item) }));

  if (targets.length === 0) return input.items;

  const tasks: Array<{ item: WooCommerceItem; id: number }> = [];
  for (const { item, ids } of targets) {
    for (const id of ids) tasks.push({ item, id });
  }

  const fetched = await runWithConcurrency(
    tasks.map(({ item, id }) => async () => {
      try {
        const url = `${apiOrigin}/wp-json/wc/v3/products/${item.id}/variations/${id}`;
        const response = await fetchImpl(url, {
          headers: {
            Accept: "application/json",
            Authorization: `Basic ${basicAuth}`,
          },
          cache: "no-store",
          signal: AbortSignal.timeout(VARIATION_TIMEOUT_MS),
        });
        if (!response.ok) return null;
        const data = (await response.json()) as unknown;
        return isRecord(data) ? data : null;
      } catch {
        return null;
      }
    }),
    VARIATION_CONCURRENCY,
  );

  const byItem = new Map<WooCommerceItem, { id: number; variant: unknown }[]>();
  tasks.forEach((task, i) => {
    const list = byItem.get(task.item) ?? [];
    list.push({ id: task.id, variant: fetched[i] });
    byItem.set(task.item, list);
  });

  const results: VariationExpansionResult[] = [];
  const replacements = new Map<WooCommerceItem, WooCommerceItem>();

  for (const { item, ids } of targets) {
    const list = byItem.get(item) ?? [];
    const failedIds: number[] = [];
    const variants: WooCommerceItem[] = [];

    for (const entry of list) {
      if (entry.variant === null) {
        failedIds.push(entry.id);
      } else {
        variants.push(entry.variant as WooCommerceItem);
      }
    }

    const complete = failedIds.length === 0;
    results.push({ item, failedVariationIds: failedIds, complete });

    if (complete) {
      replacements.set(item, { ...item, variations: variants, variants });
    } else {
      replacements.set(item, {
        ...item,
        variation_fetch_errors: failedIds,
        variations: item.variations ?? item.variants ?? [],
        variants: item.variations ?? item.variants ?? [],
      });
    }
  }

  return input.items.map((item) =>
    isRecord(item) && replacements.has(item) ? replacements.get(item)! : item,
  );
}
