import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";

// This is a source-level contract test for the canonical request format. The
// TypeScript implementation is checked by the root TypeScript compiler.
const source = await import("../src/lib/cloudflare-ingestion.ts");

test("creates deterministic UUIDv5-style ingestion run IDs", () => {
  const input = {
    userId: "085ea30d-a5ab-49c8-a4fa-fe18ad615a58",
    projectId: "42",
    direction: "wp_to_shopify",
    resource: "posts",
    idempotencyKey: "refresh-1",
  };
  const first = source.createIngestionRunId(input);
  const second = source.createIngestionRunId(input);
  assert.equal(first, second);
  assert.match(
    first,
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.notEqual(
    first,
    source.createIngestionRunId({ ...input, idempotencyKey: "refresh-2" }),
  );
});

test("signs the documented canonical request", () => {
  const headers = source.createSignedIngestionHeaders({
    secret: "test-secret",
    method: "POST",
    pathname: "/runs",
    body: '{"runId":"example"}',
    timestamp: "1700000000",
    nonce: "abcdefghijklmnopqrstuvwxyz",
  });
  const bodyHash = createHash("sha256")
    .update('{"runId":"example"}')
    .digest("hex");
  const canonical = [
    "POST",
    "/runs",
    "1700000000",
    "abcdefghijklmnopqrstuvwxyz",
    bodyHash,
  ].join("\n");
  const expected = createHmac("sha256", "test-secret")
    .update(canonical)
    .digest("hex");
  assert.equal(headers["X-MM-Ingestion-Signature"], expected);
  assert.equal(headers["X-MM-Ingestion-Timestamp"], "1700000000");
  assert.equal(headers["X-MM-Ingestion-Nonce"], "abcdefghijklmnopqrstuvwxyz");
});
