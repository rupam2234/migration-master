import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";

// ── Pure function tests (mirrors logic in src/lib/import-finalize.ts) ──

function computeBatchKey(intentId, batchIndex) {
  return createHash("sha256")
    .update(`import-intent:${intentId}:batch:${batchIndex}`)
    .digest("hex")
    .slice(0, 32);
}

function computeConnectorIdempotencyKey(intentId, batchKey) {
  return `import-intent:${intentId}:batch:${batchKey}`.slice(0, 255);
}

test("computeBatchKey is deterministic", () => {
  const intentId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
  const first = computeBatchKey(intentId, 0);
  const second = computeBatchKey(intentId, 0);
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{32}$/);
});

test("computeBatchKey differs by batch index", () => {
  const intentId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
  assert.notEqual(computeBatchKey(intentId, 0), computeBatchKey(intentId, 1));
});

test("computeConnectorIdempotencyKey is deterministic", () => {
  const intentId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
  const batchKey = "abcdef0123456789abcdef0123456789";
  const first = computeConnectorIdempotencyKey(intentId, batchKey);
  const second = computeConnectorIdempotencyKey(intentId, batchKey);
  assert.equal(first, second);
  assert.ok(first.length <= 255);
});

test("computeConnectorIdempotencyKey differs by batch key", () => {
  const intentId = "a1b2c3d4-e5f6-7890-abcd-ef1234567890";
  assert.notEqual(
    computeConnectorIdempotencyKey(intentId, "key-a"),
    computeConnectorIdempotencyKey(intentId, "key-b"),
  );
});

// ── Tests requiring a database (import_intents, import_intent_batches) ──
// These are skipped because remote Neon is unavailable, per project context.
// They would verify:

// 1. Finalization is blocked while ingestion is not COMPLETED.
// 2. Two concurrent finalizers cannot both own the lease.
// 3. An expired lease can be reclaimed.
// 4. An expired owner cannot write or renew after reclamation.
// 5. Repeated batch creation does not duplicate batches.
// 6. A CREATED batch remains completely unchanged on retry.
// 7. Connector success followed by SaaS persistence failure recovers
//    the same connector job on retry (idempotency key reuse).
// 8. A failed batch does not reset successful batches.
// 9. JOBS_CREATED is impossible while an expected batch remains incomplete.
// 10. Retrying finalization does not duplicate credit charges.

test.skip("LEASE_TESTS_SKIPPED_DB_UNAVAILABLE", () => {
  assert.ok(
    true,
    "Database-backed lease tests skipped — remote Neon unavailable",
  );
});

test.skip("BATCH_TESTS_SKIPPED_DB_UNAVAILABLE", () => {
  assert.ok(
    true,
    "Database-backed batch tests skipped — remote Neon unavailable",
  );
});

test.skip("CONNECTOR_RECOVERY_TESTS_SKIPPED_DB_UNAVAILABLE", () => {
  assert.ok(
    true,
    "Database-backed connector recovery tests skipped — remote Neon unavailable",
  );
});

test.skip("CREDIT_TESTS_SKIPPED_DB_UNAVAILABLE", () => {
  assert.ok(
    true,
    "Database-backed credit tests skipped — remote Neon unavailable",
  );
});
