import { neon } from "@neondatabase/serverless";
import { createHash, createHmac, randomBytes } from "crypto";

export type CloudflareIngestionConfig = {
  workerUrl: string;
  sharedSecret: string;
};

export type IngestionDatabase = {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<Record<string, unknown>[]>;
};

export type CloudflareIngestionError = Error & {
  code?: string;
  status?: number;
};

export type StartIngestionRunInput = {
  runId: string;
  userId: string;
  projectId: string;
  direction: "wp_to_shopify" | "shopify_to_wp";
  resource: string;
  sourceHost: string;
  sourceUrl: string;
  sourceToken?: string;
  wooConsumerKey?: string;
  wooConsumerSecret?: string;
  totalPages: number;
};

export type IngestionRunReference = {
  runId: string;
  instanceId: string;
  status: string;
};

export function getIngestionDatabase(): IngestionDatabase {
  const databaseUrl = process.env.CLOUDFLARE_INGESTION_DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error("CLOUDFLARE_INGESTION_DATABASE_URL is required");
  }
  const parsed = new URL(databaseUrl);
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("CLOUDFLARE_INGESTION_DATABASE_URL must be a Neon URL");
  }
  return neon(databaseUrl);
}

export function getCloudflareIngestionConfig(): CloudflareIngestionConfig {
  const workerUrl = process.env.CLOUDFLARE_INGESTION_URL?.trim();
  const sharedSecret = process.env.CLOUDFLARE_INGESTION_SECRET?.trim();
  if (!workerUrl) throw new Error("CLOUDFLARE_INGESTION_URL is required");
  if (!sharedSecret) {
    throw new Error("CLOUDFLARE_INGESTION_SECRET is required");
  }
  const parsed = new URL(workerUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("CLOUDFLARE_INGESTION_URL must use HTTPS");
  }
  return {
    workerUrl: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
    sharedSecret,
  };
}

export function createIngestionRunId(input: {
  userId: string;
  projectId: string;
  direction: "wp_to_shopify" | "shopify_to_wp";
  resource: string;
  idempotencyKey: string;
}): string {
  const digest = createHash("sha256")
    .update(
      [
        input.userId,
        input.projectId,
        input.direction,
        input.resource,
        input.idempotencyKey,
      ].join("\n"),
    )
    .digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function startCloudflareIngestionRun(
  config: CloudflareIngestionConfig,
  input: StartIngestionRunInput,
): Promise<IngestionRunReference> {
  return signedIngestionRequest<IngestionRunReference>(
    config,
    "POST",
    "/runs",
    input,
  );
}

export async function getCloudflareIngestionRun(
  config: CloudflareIngestionConfig,
  runId: string,
): Promise<{ runId: string; status: unknown }> {
  return signedIngestionRequest(config, "GET", `/runs/${runId}`);
}

export async function cancelCloudflareIngestionRun(
  config: CloudflareIngestionConfig,
  runId: string,
): Promise<{ runId: string; status: string }> {
  return signedIngestionRequest(config, "POST", `/runs/${runId}/cancel`);
}

export function createSignedIngestionHeaders(input: {
  secret: string;
  method: "GET" | "POST";
  pathname: string;
  body: string;
  timestamp?: string;
  nonce?: string;
}): Record<string, string> {
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000).toString();
  const nonce = input.nonce ?? randomBytes(24).toString("base64url");
  const bodyHash = createHash("sha256").update(input.body).digest("hex");
  const canonical = [
    input.method,
    input.pathname,
    timestamp,
    nonce,
    bodyHash,
  ].join("\n");
  const signature = createHmac("sha256", input.secret)
    .update(canonical)
    .digest("hex");
  return {
    "Content-Type": "application/json",
    "X-MM-Ingestion-Signature": signature,
    "X-MM-Ingestion-Timestamp": timestamp,
    "X-MM-Ingestion-Nonce": nonce,
  };
}

async function signedIngestionRequest<T>(
  config: CloudflareIngestionConfig,
  method: "GET" | "POST",
  pathname: string,
  payload?: unknown,
): Promise<T> {
  const body = payload === undefined ? "" : JSON.stringify(payload);
  const response = await fetch(`${config.workerUrl}${pathname}`, {
    method,
    headers: createSignedIngestionHeaders({
      secret: config.sharedSecret,
      method,
      pathname,
      body,
    }),
    body: method === "GET" ? undefined : body,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  const result = (await response.json().catch(() => null)) as
    { error?: { code?: string; message?: string } } | T | null;
  if (!response.ok) {
    const error =
      result && typeof result === "object" && "error" in result
        ? result.error
        : undefined;
    const failure = new Error(
      error?.message ?? `Ingestion Worker returned HTTP ${response.status}`,
    ) as CloudflareIngestionError;
    failure.code = error?.code;
    failure.status = response.status;
    throw failure;
  }
  if (!result) throw new Error("Ingestion Worker returned an empty response");
  return result as T;
}
