import crypto from "crypto";
import pool from "./db";

export type MigrationSourceResource =
  "posts" | "pages" | "media" | "categories";
export type WordPressPluginPage<T> = {
  items: T[];
  pagination: {
    page: number;
    per_page: number;
    total: number;
    total_pages?: number;
  };
};

export type SourceConnection = {
  id: string;
  siteUrl?: string;
  token: string;
  wooConsumerKey?: string;
  wooConsumerSecret?: string;
  /**
   * WooCommerce presence as reported by the plugin when it connected.
   *
   * Recorded at connect time from the site itself, so it is available
   * immediately — no round trip needed. Preferred over the questionnaire's
   * guess, and used as the fallback when the capabilities probe is unreachable.
   */
  wooCommerceActive?: boolean;
};

/** One ownership-checked lookup, shared by source APIs. */
export async function getWordPressSourceConnection(input: {
  userId: string;
  projectName: string;
}): Promise<SourceConnection | null> {
  const rows = await pool.query(
    `SELECT id, source_credentials
       FROM migration_connections
      WHERE project_name = $1
        AND user_id = $2
        AND source_platform = 'WordPress'
        AND destination_platform = 'Shopify'
        AND source_status = 'CONNECTED'
      LIMIT 1`,
    [input.projectName, input.userId],
  );
  const credentials = rows?.[0]?.source_credentials;
  const siteUrl =
    typeof credentials?.siteUrl === "string" ? credentials.siteUrl : "";
  const token =
    typeof credentials?.connectorToken === "string"
      ? credentials.connectorToken
      : "";
  if (!rows?.[0]?.id || !siteUrl || !token) return null;

  return {
    id: String(rows[0].id),
    siteUrl,
    token,
    wooConsumerKey:
      typeof credentials?.wooConsumerKey === "string"
        ? credentials.wooConsumerKey
        : undefined,
    wooConsumerSecret:
      typeof credentials?.wooConsumerSecret === "string"
        ? credentials.wooConsumerSecret
        : undefined,
    wooCommerceActive:
      typeof credentials?.wooCommerceActive === "boolean"
        ? credentials.wooCommerceActive
        : undefined,
  };
}

export type WooCommercePage<T> = { items: T[]; totalPages: number };

/** Fetch one bounded WooCommerce page using the project's read-only keys. */
export async function fetchWooCommercePage<T>(input: {
  connection: SourceConnection;
  resource: "products" | "orders" | "customers" | "coupons";
  page?: number;
  perPage?: number;
  signal?: AbortSignal;
}): Promise<WooCommercePage<T>> {
  if (!input.connection.wooConsumerKey || !input.connection.wooConsumerSecret) {
    throw new Error("WooCommerce API credentials are not configured");
  }

  const origin = getWordPressSourceOrigin(input.connection.siteUrl ?? "");
  const page = Math.max(1, input.page ?? 1);
  const perPage = Math.min(100, Math.max(1, input.perPage ?? 50));
  const url = new URL(`${origin}/wp-json/wc/v3/${input.resource}`);
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", String(perPage));

  const basicAuth = Buffer.from(
    `${input.connection.wooConsumerKey}:${input.connection.wooConsumerSecret}`,
  ).toString("base64");
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      Authorization: `Basic ${basicAuth}`,
    },
    cache: "no-store",
    signal: input.signal ?? AbortSignal.timeout(20_000),
  });
  if (!response.ok)
    throw new Error(`WooCommerce request failed: ${response.status}`);

  const items = (await response.json()) as T[];
  return {
    items: Array.isArray(items) ? items : [],
    totalPages: Math.max(
      1,
      Number(response.headers.get("X-WP-TotalPages")) || 1,
    ),
  };
}

export function getWordPressSourceOrigin(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

/** Fetch one bounded page from the plugin. The token never enters the URL. */
export async function fetchWordPressPluginPage<T>(input: {
  connection: SourceConnection;
  path:
    "capabilities" | "url-inventory" | "posts" | "pages" | "media" | "terms";
  params?: Record<string, string | number>;
  signal?: AbortSignal;
}): Promise<WordPressPluginPage<T> | T> {
  const url = new URL(
    `${getWordPressSourceOrigin(input.connection.siteUrl ?? "")}/wp-json/migration-master/v1/${input.path}`,
  );
  for (const [key, value] of Object.entries(input.params ?? {}))
    url.searchParams.set(key, String(value));

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "X-Migration-Master-Token": input.connection.token,
    },
    cache: "no-store",
    signal: input.signal ?? AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(`WordPress connector request failed: ${response.status}`);

  return response.json() as Promise<WordPressPluginPage<T> | T>;
}

export const WORDPRESS_SOURCE_PLATFORM = "WordPress";
export const SHOPIFY_DESTINATION_PLATFORM = "Shopify";

export type WordPressConnectorState =
  "PENDING_CONNECTOR" | "CONNECTED" | "DISCONNECTED";

export interface WordPressConnectorCredentials {
  connectorTokenHash: string;
  connectorState: WordPressConnectorState;
  connectorVersion: string;
  createdAt?: string;
  connectedAt?: string;
  siteUrl?: string;
  siteName?: string;
  restUrl?: string;
  adminUrl?: string;
  wpVersion?: string;
  pluginVersion?: string;
}

export function normalizePlatformName(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

export function isWordPressToShopifyFlow(
  sourcePlatform?: string | null,
  destinationPlatform?: string | null,
) {
  return (
    normalizePlatformName(sourcePlatform) === "wordpress" &&
    normalizePlatformName(destinationPlatform) === "shopify"
  );
}

export function generateWordPressConnectorToken() {
  return `mmwp_${crypto.randomBytes(24).toString("base64url")}`;
}

export function hashWordPressConnectorToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function buildWordPressConnectorCredentials(token: string) {
  const tokenHash = hashWordPressConnectorToken(token);

  return {
    connectorTokenHash: tokenHash,
    connectorState: "PENDING_CONNECTOR" as WordPressConnectorState,
    connectorVersion: "1.0.0",
    createdAt: new Date().toISOString(),
  };
}
