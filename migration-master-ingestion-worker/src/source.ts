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

  const basicAuth = btoa(
    `${input.wooConsumerKey}:${input.wooConsumerSecret}`,
  );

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



