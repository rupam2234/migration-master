import { createHmac } from "node:crypto";

/**
 * Server-to-server client for the standalone Shopify connector.
 *
 * The connector is deployed separately from Migration Master. The only shared
 * credential is the per-connection channelSecret stored in Neon; it is never
 * exposed to the browser.
 */
const DEFAULT_CONNECTOR_URL = "https://shopify.migrationmaster.online";

export type ShopifyConnectorStatus = {
  connectionId: string;
  shopDomain: string;
  channelStatus: string;
  readyForImports: boolean;
  shopifyTokenState: "ACTIVE" | "EXPIRED" | "REFRESHABLE" | "MISSING";
  sessionValid: boolean;
  session: {
    isOnline: boolean;
    scope: string | null;
    expiresAt: string | null;
  } | null;
  /**
   * Whether the store's granted scopes are known at all.
   *
   * A session that predates scope tracking has no recorded scope. That is a
   * different state from "missing scopes", and it must not be reported as a
   * list of permissions the store has not approved — it may well hold them.
   */
  scopesKnown?: boolean;
  /**
   * The scopes this store has not approved yet, or null when they are unknown.
   *
   * A store that authorised the app before a scope was added still holds the
   * old, narrower grant, so every write it is missing fails with "Not
   * authorized" part way through an import.
   */
  missingScopes?: string[] | null;
  requiredScopes?: string[];
  serverTimeUtc: string;
};

export function getShopifyConnectorUrl(): string {
  return (process.env.SHOPIFY_CONNECTOR_URL ?? DEFAULT_CONNECTOR_URL).replace(
    /\/$/,
    "",
  );
}

export type ShopifyConnectionReadiness = {
  /** A live, usable Shopify app session was confirmed. */
  connected: boolean;
  /** The connector explicitly confirmed that no Shopify app session exists. */
  appMissing: boolean;
  /** The persisted state claims connected, but live verification was unavailable. */
  verificationFailed: boolean;
  /** Whether the live connector confirmed an installed app session. */
  appInstalled: boolean;
  /** The installed app session exists but its token must be re-authorized. */
  reauthorizationRequired: boolean;
};

/**
 * Resolves the effective Shopify destination state.
 *
 * `destination_status` only records that OAuth completed at some point. It is
 * not proof that the Shopify app is still installed: uninstalling the app
 * deletes the connector session but leaves the SaaS-owned project flag intact.
 * A verified live session is therefore required before reporting connected.
 */
export function resolveShopifyConnectionReadiness(input: {
  storedStatus: string | null;
  channelProvisioned: boolean;
  connectorStatus: ShopifyConnectorStatus | null;
}): ShopifyConnectionReadiness {
  const storedConnected = input.storedStatus === "CONNECTED";
  const status = input.connectorStatus;
  const appMissing =
    storedConnected &&
    status?.shopifyTokenState === "MISSING" &&
    status.session === null;
  const verificationFailed =
    storedConnected && input.channelProvisioned && status === null;
  const appInstalled =
    status?.shopifyTokenState === "ACTIVE" ||
    status?.shopifyTokenState === "REFRESHABLE" ||
    status?.shopifyTokenState === "EXPIRED";
  const reauthorizationRequired = status?.shopifyTokenState === "EXPIRED";
  const connected =
    storedConnected &&
    input.channelProvisioned &&
    status?.readyForImports === true &&
    status.shopifyTokenState !== "MISSING" &&
    status.shopifyTokenState !== "EXPIRED";

  return {
    connected,
    appMissing,
    verificationFailed,
    appInstalled,
    reauthorizationRequired,
  };
}

type SignedRequestOptions = {
  method?: "GET" | "POST";
  body?: unknown;
  timeoutMs?: number;
};

export class ShopifyConnectorRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ShopifyConnectorRequestError";
    this.status = status;
  }
}

function connectorError(
  status: number,
  body: unknown,
): ShopifyConnectorRequestError {
  const message =
    body && typeof body === "object" && "error" in body
      ? (body as { error?: { message?: string } }).error?.message
      : undefined;
  return new ShopifyConnectorRequestError(
    status,
    message ?? `Shopify connector returned HTTP ${status}`,
  );
}

/** One signed request contract for all SaaS → connector calls. */
export async function callShopifyConnector<T>(input: {
  connectionId: string;
  channelSecret: string;
  path: string;
  options?: SignedRequestOptions;
}): Promise<T> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody =
    input.options?.body === undefined ? "" : JSON.stringify(input.options.body);
  const signature = createHmac("sha256", input.channelSecret)
    .update(`${rawBody}.${timestamp}.${input.connectionId}`)
    .digest("hex");
  const url = `${getShopifyConnectorUrl()}${input.path}`;
  const response = await fetch(url, {
    method: input.options?.method ?? (rawBody ? "POST" : "GET"),
    ...(rawBody ? { body: rawBody } : {}),
    headers: {
      Accept: "application/json",
      ...(rawBody ? { "Content-Type": "application/json" } : {}),
      "X-MM-Connection-Id": input.connectionId,
      "X-MM-Timestamp": timestamp,
      "X-MM-Signature": signature,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(input.options?.timeoutMs ?? 20_000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) throw connectorError(response.status, body);
  return body as T;
}

export type ShopifyLocation = {
  id: string;
  name: string;
  isActive: boolean;
  address: string[] | null;
};

export async function listShopifyLocations(input: {
  connectionId: string;
  channelSecret: string;
}) {
  const locations: ShopifyLocation[] = [];
  let after: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const url = new URL(`${getShopifyConnectorUrl()}/api/mm/v1/locations`);
    if (after) url.searchParams.set("after", after);
    const response = await fetch(url, {
      method: "GET",
      headers: signedHeaders(input.connectionId, input.channelSecret, ""),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw connectorError(response.status, body);
    locations.push(...((body.locations ?? []) as ShopifyLocation[]));
    if (!body.hasNextPage) break;
    after = body.endCursor;
    if (!after) break;
  }
  return locations.filter((location) => location.isActive);
}

function signedHeaders(
  connectionId: string,
  channelSecret: string,
  rawBody: string,
) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac("sha256", channelSecret)
    .update(`${rawBody}.${timestamp}.${connectionId}`)
    .digest("hex");
  return {
    Accept: "application/json",
    "X-MM-Connection-Id": connectionId,
    "X-MM-Timestamp": timestamp,
    "X-MM-Signature": signature,
  };
}

export type ShopifyImportItem = {
  externalId: string;
  status: string;
  /** Sub-step the product reached: PRODUCT, MEDIA, VARIANTS, COLLECTIONS, DONE. */
  stage?: string | null;
  imagesExpected?: number | null;
  imagesAttached?: number | null;
  shopifyId: string | null;
  error: string | null;
  attempts: number;
};

export type ShopifyImportJob = {
  id: string;
  resource: string;
  status: string;
  cursor: number;
  totalItems: number;
  processed: number;
  succeeded: number;
  /** Products that already existed in Shopify and were completed/backfilled. */
  updated?: number;
  failed: number;
  skipped?: number;
  error: string | null;
  items?: ShopifyImportItem[];
};

export type ShopifyBlog = { id: string; title: string; handle: string };

export type ShopifyCollection = { id: string; title: string; handle: string };

/**
 * The store's blogs.
 *
 * Articles must belong to a blog and there is no safe default, so the SaaS asks
 * for the list and lets the merchant choose. Requires `read_content`.
 */
export async function listShopifyBlogs(input: {
  connectionId: string;
  channelSecret: string;
}) {
  const body = await callShopifyConnector<{
    blogs?: Array<{ id: string; title: string; handle: string }>;
    error?: { message?: string };
  }>({
    connectionId: input.connectionId,
    channelSecret: input.channelSecret,
    path: "/api/mm/v1/blogs",
  });
  if (body.error?.message) throw new Error(body.error.message);
  return (body.blogs ?? []) as ShopifyBlog[];
}

/**
 * The store's collections.
 *
 * WordPress categories can be mapped to Shopify collections so imported
 * products/articles land in the right place. Requires `read_content`.
 */
export async function listShopifyCollections(input: {
  connectionId: string;
  channelSecret: string;
}) {
  const body = await callShopifyConnector<{
    collections?: Array<{ id: string; title: string; handle: string }>;
    error?: { message?: string };
  }>({
    connectionId: input.connectionId,
    channelSecret: input.channelSecret,
    path: "/api/mm/v1/collections",
  });
  if (body.error?.message) throw new Error(body.error.message);
  return (body.collections ?? []) as ShopifyCollection[];
}

export function createShopifyImportJob(input: {
  connectionId: string;
  channelSecret: string;
  /**
   * Which writer the connector should dispatch to. The connector owns the list
   * of resources it can write and rejects anything else, so this is sent as a
   * plain string rather than narrowed here — the two lists would otherwise have
   * to be kept in step by hand.
   */
  resource: string;
  items: Array<{ externalId: string; payload: Record<string, unknown> }>;
}) {
  return callShopifyConnector<{ job: ShopifyImportJob }>({
    connectionId: input.connectionId,
    channelSecret: input.channelSecret,
    path: "/api/mm/v1/imports",
    options: { method: "POST", body: input, timeoutMs: 45_000 },
  });
}

/**
 * Processes one bounded slice of the job. The connector never runs a whole
 * batch inline, so this is called repeatedly (see the tick route) until the job
 * reports a terminal status.
 */
export function startShopifyImportJob(input: {
  connectionId: string;
  channelSecret: string;
  jobId: string;
}) {
  return callShopifyConnector<{ job: ShopifyImportJob }>({
    connectionId: input.connectionId,
    channelSecret: input.channelSecret,
    path: `/api/mm/v1/imports/${encodeURIComponent(input.jobId)}/start`,
    options: { method: "POST", body: {}, timeoutMs: 55_000 },
  });
}

export function getShopifyImportJob(input: {
  connectionId: string;
  channelSecret: string;
  jobId: string;
}) {
  return callShopifyConnector<{ job: ShopifyImportJob }>({
    connectionId: input.connectionId,
    channelSecret: input.channelSecret,
    path: `/api/mm/v1/imports?jobId=${encodeURIComponent(input.jobId)}`,
  });
}

export async function getShopifyConnectorStatus(input: {
  connectionId: string;
  channelSecret: string;
}): Promise<ShopifyConnectorStatus> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const rawBody = "";
  const signature = createHmac("sha256", input.channelSecret)
    .update(`${rawBody}.${timestamp}.${input.connectionId}`)
    .digest("hex");

  const response = await fetch(
    `${getShopifyConnectorUrl()}/api/mm/v1/connection/status`,
    {
      method: "GET",
      headers: {
        "X-MM-Connection-Id": input.connectionId,
        "X-MM-Timestamp": timestamp,
        "X-MM-Signature": signature,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      body?.error?.message ??
      `Shopify connector returned HTTP ${response.status}`;
    throw new Error(message);
  }

  if (!body || typeof body !== "object") {
    throw new Error("Shopify connector returned an invalid status response");
  }

  return body as ShopifyConnectorStatus;
}
