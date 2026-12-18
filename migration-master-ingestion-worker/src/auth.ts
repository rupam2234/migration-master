export const SIGNATURE_HEADER = "x-mm-ingestion-signature";
export const TIMESTAMP_HEADER = "x-mm-ingestion-timestamp";
export const NONCE_HEADER = "x-mm-ingestion-nonce";

export type AuthFailureCode =
  | "MISSING_SIGNATURE_HEADERS"
  | "INVALID_TIMESTAMP"
  | "EXPIRED_SIGNATURE"
  | "INVALID_SIGNATURE"
  | "REPLAYED_REQUEST"
  | "REPLAY_PROTECTION_UNAVAILABLE";

export type AuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; code: AuthFailureCode; message: string };

export type NonceStore = {
  consume(
    namespace: string,
    nonce: string,
    ttlSeconds: number,
  ): Promise<boolean>;
};

export async function canonicalRequest(input: {
  method: string;
  pathname: string;
  timestamp: string;
  nonce: string;
  body: string;
}): Promise<string> {
  const bodyHash = await sha256Hex(input.body);
  return [
    input.method.toUpperCase(),
    input.pathname,
    input.timestamp,
    input.nonce,
    bodyHash,
  ].join("\n");
}

export async function signRequest(input: {
  secret: string;
  method: string;
  pathname: string;
  timestamp: string;
  nonce: string;
  body: string;
}): Promise<string> {
  const canonical = await canonicalRequest(input);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(canonical),
  );
  return bytesToHex(new Uint8Array(signature));
}

export async function verifySignedRequest(input: {
  request: Request;
  body: string;
  secret: string;
  maxAgeSeconds: number;
  nonceStore: NonceStore;
  nowSeconds?: number;
}): Promise<AuthResult> {
  const signature = input.request.headers.get(SIGNATURE_HEADER);
  const timestamp = input.request.headers.get(TIMESTAMP_HEADER);
  const nonce = input.request.headers.get(NONCE_HEADER);

  if (!signature || !timestamp || !nonce) {
    return failure(
      401,
      "MISSING_SIGNATURE_HEADERS",
      "Signature headers are required",
    );
  }

  if (!/^\d{1,12}$/.test(timestamp) || !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) {
    return failure(
      401,
      "INVALID_TIMESTAMP",
      "Timestamp or nonce format is invalid",
    );
  }

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const requestSeconds = Number(timestamp);
  if (Math.abs(now - requestSeconds) > input.maxAgeSeconds) {
    return failure(401, "EXPIRED_SIGNATURE", "Signed request has expired");
  }

  const expected = await signRequest({
    secret: input.secret,
    method: input.request.method,
    pathname: new URL(input.request.url).pathname,
    timestamp,
    nonce,
    body: input.body,
  });

  if (!constantTimeEqual(signature, expected)) {
    return failure(401, "INVALID_SIGNATURE", "Request signature is invalid");
  }

  let consumed: boolean;
  try {
    consumed = await input.nonceStore.consume(
      "ingestion",
      nonce,
      input.maxAgeSeconds * 2,
    );
  } catch {
    return failure(
      503,
      "REPLAY_PROTECTION_UNAVAILABLE",
      "Replay protection is temporarily unavailable",
    );
  }

  if (!consumed) {
    return failure(401, "REPLAYED_REQUEST", "Signed request was already used");
  }

  return { ok: true };
}

export function createUpstashNonceStore(input: {
  restUrl: string;
  restToken: string;
}): NonceStore {
  return {
    async consume(namespace, nonce, ttlSeconds) {
      const key = `mm:ingestion:nonce:${namespace}:${nonce}`;
      const response = await fetch(input.restUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${input.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(["SET", key, "1", "NX", "EX", ttlSeconds]),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });

      if (!response.ok) {
        throw new Error(`Upstash returned HTTP ${response.status}`);
      }

      const result = (await response.json()) as { result?: string | null };
      return result.result === "OK";
    },
  };
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return bytesToHex(new Uint8Array(digest));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function failure(
  status: 401 | 503,
  code: AuthFailureCode,
  message: string,
): AuthResult {
  return { ok: false, status, code, message };
}
