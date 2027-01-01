import type { Direction, IngestionRunRequest } from "./types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const RESOURCE_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const HOST_PATTERN = /^[a-z0-9.-]{1,253}$/i;
const PRIVATE_IPV4_PATTERN =
  /^(10\.|127\.|169\.254\.|192\.168\.|0\.|224\.|240\.)/i;

export type ValidationResult =
  { ok: true; value: IngestionRunRequest } | { ok: false; message: string };

export function parseRunRequest(
  value: unknown,
  maxPages: number,
): ValidationResult {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return invalid("Request body must be an object");
  }

  const body = value as Record<string, unknown>;
  const runId = body.runId;
  const userId = body.userId;
  const projectId = body.projectId;
  const direction = body.direction;
  const resource = body.resource;
  const sourceHost = body.sourceHost;
  const sourceUrl = body.sourceUrl;
  const sourceToken = body.sourceToken;
  const totalPages = body.totalPages;

  if (typeof runId !== "string" || !UUID_PATTERN.test(runId)) {
    return invalid("runId must be a UUID");
  }
  if (typeof userId !== "string" || !UUID_PATTERN.test(userId)) {
    return invalid("userId must be a UUID");
  }
  if (typeof projectId !== "string" || !PROJECT_ID_PATTERN.test(projectId)) {
    return invalid("projectId format is invalid");
  }
  if (!isDirection(direction)) {
    return invalid("direction must be shopify_to_wp or wp_to_shopify");
  }
  if (typeof resource !== "string" || !RESOURCE_PATTERN.test(resource)) {
    return invalid("resource format is invalid");
  }
  if (direction !== "wp_to_shopify") {
    return invalid("only wp_to_shopify ingestion is supported");
  }

  const wooResources = new Set(["products", "customers", "coupons", "orders"]);
  const isWoo = wooResources.has(resource);

  let wooConsumerKey: string | undefined;
  let wooConsumerSecret: string | undefined;

  if (!isWoo) {
    // WordPress plugin resources require an encrypted source token
    if (
      typeof sourceToken !== "string" ||
      sourceToken.length < 16 ||
      sourceToken.length > 512
    ) {
      return invalid("sourceToken format is invalid");
    }
  } else {
    // WooCommerce resources require Basic Auth credentials
    const key = body.wooConsumerKey;
    const secret = body.wooConsumerSecret;
    if (
      typeof key !== "string" ||
      key.length < 1 ||
      typeof secret !== "string" ||
      secret.length < 1
    ) {
      return invalid("WooCommerce consumer key and secret are required");
    }
    wooConsumerKey = key;
    wooConsumerSecret = secret;
  }
  if (
    typeof sourceHost !== "string" ||
    !HOST_PATTERN.test(sourceHost) ||
    sourceHost !== sourceHost.toLowerCase() ||
    isPrivateSourceHost(sourceHost)
  ) {
    return invalid("sourceHost format is invalid");
  }
  if (
    typeof sourceUrl !== "string" ||
    !isAllowedSourceUrl(sourceUrl, sourceHost)
  ) {
    return invalid("sourceUrl must be HTTPS and match sourceHost");
  }
  if (
    typeof totalPages !== "number" ||
    !Number.isInteger(totalPages) ||
    totalPages < 1 ||
    totalPages > maxPages
  ) {
    return invalid(`totalPages must be between 1 and ${maxPages}`);
  }

  return {
    ok: true,
    value: {
      runId,
      userId,
      projectId,
      direction,
      resource,
      sourceHost,
      sourceUrl,
      sourceToken: typeof sourceToken === "string" ? sourceToken : "",
      wooConsumerKey,
      wooConsumerSecret,
      totalPages,
    },
  };
}

function isDirection(value: unknown): value is Direction {
  return value === "shopify_to_wp" || value === "wp_to_shopify";
}

function isAllowedSourceUrl(value: string, sourceHost: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.username === "" &&
      url.password === "" &&
      url.hostname === sourceHost &&
      !isPrivateSourceHost(url.hostname)
    );
  } catch {
    return false;
  }
}

function isPrivateSourceHost(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd")) {
    return true;
  }
  if (host.startsWith("[")) return true;
  return PRIVATE_IPV4_PATTERN.test(host);
}

function invalid(message: string): ValidationResult {
  return { ok: false, message };
}
