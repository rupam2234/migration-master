import { describe, expect, it } from "vitest";

import { signRequest, verifySignedRequest, type NonceStore } from "../src/auth";

const secret = "a-test-secret-that-is-long-enough-for-hmac";
const now = 1_800_000_000;

function consumeOnce(): NonceStore {
  const seen = new Set<string>();
  return {
    async consume(namespace, nonce) {
      const key = `${namespace}:${nonce}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
  };
}

async function signedRequest(input?: {
  timestamp?: string;
  nonce?: string;
  signature?: string;
  body?: string;
}) {
  const body = input?.body ?? "";
  const timestamp = input?.timestamp ?? now.toString();
  const nonce = input?.nonce ?? "nonce_abcdefghijklmnop";
  const pathname = "/runs";
  const signature =
    input?.signature ??
    (await signRequest({
      secret,
      method: "POST",
      pathname,
      timestamp,
      nonce,
      body,
    }));

  return new Request(`https://worker.example${pathname}`, {
    method: "POST",
    body,
    headers: {
      "x-mm-ingestion-signature": signature,
      "x-mm-ingestion-timestamp": timestamp,
      "x-mm-ingestion-nonce": nonce,
    },
  });
}

describe("signed ingestion requests", () => {
  it("accepts a valid request", async () => {
    const result = await verifySignedRequest({
      request: await signedRequest(),
      body: "",
      secret,
      maxAgeSeconds: 300,
      nonceStore: consumeOnce(),
      nowSeconds: now,
    });

    expect(result).toEqual({ ok: true });
  });

  it("rejects a stale request", async () => {
    const result = await verifySignedRequest({
      request: await signedRequest({ timestamp: (now - 301).toString() }),
      body: "",
      secret,
      maxAgeSeconds: 300,
      nonceStore: consumeOnce(),
      nowSeconds: now,
    });

    expect(result).toMatchObject({ ok: false, code: "EXPIRED_SIGNATURE" });
  });

  it("rejects a replayed nonce", async () => {
    const request = await signedRequest();
    const nonceStore = consumeOnce();
    const input = {
      request,
      body: "",
      secret,
      maxAgeSeconds: 300,
      nonceStore,
      nowSeconds: now,
    };

    expect((await verifySignedRequest(input)).ok).toBe(true);
    expect(await verifySignedRequest(input)).toMatchObject({
      ok: false,
      code: "REPLAYED_REQUEST",
    });
  });

  it("fails closed when replay protection is unavailable", async () => {
    const result = await verifySignedRequest({
      request: await signedRequest(),
      body: "",
      secret,
      maxAgeSeconds: 300,
      nonceStore: {
        async consume() {
          throw new Error("Redis unavailable");
        },
      },
      nowSeconds: now,
    });

    expect(result).toMatchObject({
      ok: false,
      status: 503,
      code: "REPLAY_PROTECTION_UNAVAILABLE",
    });
  });

  it("rejects a modified body", async () => {
    const request = await signedRequest({ body: "{}" });
    const result = await verifySignedRequest({
      request,
      body: '{"changed":true}',
      secret,
      maxAgeSeconds: 300,
      nonceStore: consumeOnce(),
      nowSeconds: now,
    });

    expect(result).toMatchObject({ ok: false, code: "INVALID_SIGNATURE" });
  });
});
