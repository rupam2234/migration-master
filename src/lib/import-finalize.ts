import { createHash } from "crypto";
import pool from "./db";
import { normalizeItemIds } from "./credit-ownership";
import {
  quoteOwnedCredits,
  settleOwnedItemCredits,
  type ItemScope,
} from "./credit-ownership";
import {
  getImportResource,
  creditScopeFor,
  type ImportResourceConfig,
} from "./import-resources";
import { readSnapshotPage, type SnapshotRow } from "./snapshots";
import { normalizeImportRecord, validateImportRecord } from "./import-records";

export const FINALIZE_BATCH_SIZE = 25;
export const FINALIZER_LEASE_MS = 5 * 60 * 1000;
export const LEASE_ACQUIRE_RETRIES = 3;

export function computeBatchKey(intentId: string, batchIndex: number): string {
  return createHash("sha256")
    .update(`import-intent:${intentId}:batch:${batchIndex}`)
    .digest("hex")
    .slice(0, 32);
}

export function computeConnectorIdempotencyKey(
  intentId: string,
  batchKey: string,
): string {
  return `import-intent:${intentId}:batch:${batchKey}`.slice(0, 255);
}

type ValidatedItem = {
  externalId: string;
  payload: Record<string, unknown>;
  title: string;
  imageCount: number;
  valid: boolean;
  issues: string[];
};

async function readAndValidateItems(
  snapshot: SnapshotRow | null,
  selectedIds: string[],
  resource: ImportResourceConfig,
): Promise<{
  validItems: ValidatedItem[];
  skippedItems: Array<{ externalId: string; reason: string }>;
  totalSnapshotItems: number;
}> {
  const selectedSet = new Set(normalizeItemIds(selectedIds));
  const validItems: ValidatedItem[] = [];
  const skippedItems: Array<{ externalId: string; reason: string }> = [];
  let totalSnapshotItems = 0;

  if (!snapshot) {
    return { validItems, skippedItems, totalSnapshotItems: 0 };
  }

  for (let pageNo = 1; pageNo <= snapshot.total_pages; pageNo += 1) {
    const pageItems = await readSnapshotPage(snapshot.id, pageNo);
    totalSnapshotItems += pageItems.length;

    for (const raw of pageItems) {
      const record = normalizeImportRecord(resource.key, raw);
      if (!selectedSet.has(record.sourceId)) continue;

      const validation = validateImportRecord(resource.key, record);
      if (!validation.valid) {
        skippedItems.push({
          externalId: record.sourceId,
          reason: validation.issues
            .filter((i) => i.severity === "error")
            .map((i) => i.message)
            .join("; "),
        });
        continue;
      }

      validItems.push({
        externalId: record.sourceId,
        payload: record.payload,
        title: record.title,
        imageCount: record.imageCount,
        valid: true,
        issues: validation.issues
          .filter((i) => i.severity === "warning")
          .map((i) => i.message),
      });
    }
  }

  return { validItems, skippedItems, totalSnapshotItems };
}

async function acquireFinalizerLease(
  intentId: string,
  token: string,
  expiresAt: Date,
): Promise<boolean> {
  const rows = await pool.query(
    `UPDATE import_intents
        SET finalizer_token = $2,
            finalizer_expires_at = $3,
            updated_at = NOW()
      WHERE id = $1
        AND (finalizer_expires_at IS NULL OR finalizer_expires_at < NOW())
      RETURNING id`,
    [intentId, token, expiresAt],
  );
  return rows.length > 0;
}

async function renewFinalizerLease(
  intentId: string,
  token: string,
  expiresAt: Date,
): Promise<boolean> {
  const rows = await pool.query(
    `UPDATE import_intents
        SET finalizer_expires_at = $3,
            updated_at = NOW()
      WHERE id = $1
        AND finalizer_token = $2
        AND finalizer_expires_at > NOW()
      RETURNING id`,
    [intentId, token, expiresAt],
  );
  return rows.length > 0;
}

/**
 * Detailed result of reading an ingestion run status.
 */
export type IngestionRunStatusResult = {
  /** The run status string, e.g. "COMPLETED", "RUNNING", "FAILED", "CANCELLED". */
  status: string;
  /** True when the Worker reports the run does not exist (HTTP 404). */
  notFound: boolean;
};

/**
 * Reads the ingestion run status from the Cloudflare Worker.
 *
 * Throws on temporary lookup failures (network, auth, server error) so the
 * caller can treat them as recoverable. Returns { notFound: true } when the
 * Worker reports the run does not exist — the caller decides whether that is
 * a confirmed failure or a recoverable state.
 */
export async function readIngestionRunStatus(
  runId: string,
): Promise<IngestionRunStatusResult> {
  const { getCloudflareIngestionConfig, getCloudflareIngestionRun } =
    await import("./cloudflare-ingestion");
  const config = getCloudflareIngestionConfig();
  try {
    const result = await getCloudflareIngestionRun(config, runId);
    const status =
      result && typeof result === "object" && "status" in result
        ? String(result.status)
        : "UNKNOWN";
    return { status, notFound: false };
  } catch (err) {
    // A 404 from the Worker means the run does not exist in the Worker's
    // records. Do not treat this as confirmed failure — the run may have been
    // accepted but not yet visible, or the start request may have timed out
    // before the Worker recorded it. Return notFound so the caller can keep
    // the intent recoverable.
    const status =
      err instanceof Error && "status" in err
        ? Number((err as { status?: number }).status)
        : 0;
    if (status === 404) {
      return { status: "NOT_FOUND", notFound: true };
    }
    throw err;
  }
}

export async function quoteImportCredits(input: {
  userId: string;
  project: string;
  itemIds: string[];
  resource: string;
}): Promise<{
  selected: number;
  alreadyOwned: number;
  billable: number;
  balance: number;
  affordable: boolean;
}> {
  const scope: ItemScope = {
    direction: "wp_to_shopify",
    resource: creditScopeFor(input.resource),
  };
  const quote = await quoteOwnedCredits({
    userId: input.userId,
    project: input.project,
    direction: scope.direction,
    resource: scope.resource,
    itemIds: input.itemIds,
  });
  return {
    selected: quote.selected,
    alreadyOwned: quote.alreadyOwned,
    billable: quote.billable,
    balance: quote.balance,
    affordable: quote.affordable,
  };
}

export async function finalizeImportIntent(input: {
  intentId: string;
  userId: string;
  project: string;
  runId: string;
  resourceKey: string;
  selectedIds: string[];
  connectionId: string;
  channelSecret: string;
}): Promise<{
  intentId: string;
  status: string;
  batches: Array<{
    batchIndex: number;
    batchKey: string;
    status: string;
    connectorJobId: string | null;
    itemCount: number;
    error: string | null;
  }>;
  skippedItems: Array<{ externalId: string; reason: string }>;
}> {
  const {
    intentId,
    userId,
    project,
    runId,
    resourceKey,
    selectedIds,
    connectionId,
    channelSecret,
  } = input;

  const resource = getImportResource(resourceKey);
  if (!resource) {
    throw new Error(`Unsupported import resource: ${resourceKey}`);
  }

  // ── Step 1: Confirm ingestion is COMPLETED before finalizing ──────────────
  let runStatus: IngestionRunStatusResult;
  try {
    runStatus = await readIngestionRunStatus(runId);
  } catch (lookupErr) {
    throw new Error(
      `Unable to read ingestion run status: ${
        lookupErr instanceof Error ? lookupErr.message : String(lookupErr)
      }`,
    );
  }

  const ingestionStatus = runStatus.status;

  // NOT_FOUND means the Worker has no record of this run. Do not treat it as
  // confirmed failure — the run may have been accepted but not yet visible,
  // or the start request may have timed out before the Worker recorded it.
  // Leave the intent INGESTING so a later retry can re-check.
  if (runStatus.notFound) {
    throw new Error(
      `Ingestion run not found (status: ${ingestionStatus}); run may still be processing`,
    );
  }

  if (ingestionStatus !== "COMPLETED") {
    throw new Error(
      `Ingestion run is not completed (status: ${ingestionStatus}); cannot finalize yet`,
    );
  }

  // ── Step 2: Acquire the finalizer lease ───────────────────────────────────
  const token = createHash("sha256")
    .update(`finalizer:${intentId}:${Date.now()}:${Math.random()}`)
    .digest("hex");
  const expiresAt = new Date(Date.now() + FINALIZER_LEASE_MS);

  let leaseAcquired = false;
  for (let attempt = 0; attempt < LEASE_ACQUIRE_RETRIES; attempt += 1) {
    leaseAcquired = await acquireFinalizerLease(intentId, token, expiresAt);
    if (leaseAcquired) break;
    await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
  }
  if (!leaseAcquired) {
    throw new Error(
      "Could not acquire finalizer lease — another worker is finalizing this intent",
    );
  }

  try {
    // ── Step 3: Read and validate snapshot items ────────────────────────────
    const snapshot = await getSnapshotForRun(runId);
    const { validItems, skippedItems } = await readAndValidateItems(
      snapshot,
      selectedIds,
      resource,
    );

    if (validItems.length === 0 && skippedItems.length === 0) {
      await markIntentJobsCreated(intentId, token);
      return { intentId, status: "JOBS_CREATED", batches: [], skippedItems };
    }

    // ── Step 4: Quote credits before creating connector jobs ────────────────
    const itemIds = validItems.map((item) => item.externalId);
    const creditQuote = await quoteImportCredits({
      userId,
      project,
      itemIds,
      resource: resourceKey,
    });
    if (!creditQuote.affordable) {
      await markIntentFailed(
        intentId,
        token,
        "Insufficient credits for import",
      );
      throw new Error("Insufficient credits for import");
    }

    // ── Step 5: Create batches deterministically ────────────────────────────
    const batches = chunkItems(validItems, FINALIZE_BATCH_SIZE).map(
      (items, index) => ({
        batchIndex: index,
        batchKey: computeBatchKey(intentId, index),
        items,
      }),
    );

    const persistedBatches: Array<{
      batchIndex: number;
      batchKey: string;
      status: string;
      connectorJobId: string | null;
      itemCount: number;
      error: string | null;
    }> = [];

    let allCreated = true;
    let anyFailed = false;

    for (const batch of batches) {
      await renewFinalizerLease(
        intentId,
        token,
        new Date(Date.now() + FINALIZER_LEASE_MS),
      );

      const existingBatch = await getBatchIfExists(intentId, batch.batchKey);
      if (existingBatch) {
        persistedBatches.push({
          batchIndex: batch.batchIndex,
          batchKey: batch.batchKey,
          status: existingBatch.status,
          connectorJobId: existingBatch.connector_job_id ?? null,
          itemCount: existingBatch.item_count,
          error: existingBatch.error ?? null,
        });
        if (
          existingBatch.status !== "CREATED" &&
          existingBatch.status !== "SKIPPED"
        ) {
          allCreated = false;
          if (existingBatch.status === "FAILED") anyFailed = true;
        }
        continue;
      }

      const insertRows = await pool.query(
        `WITH locked_intent AS (
          SELECT 1 FROM import_intents
           WHERE id = $1
             AND finalizer_token = $5
             AND finalizer_expires_at > NOW()
           FOR UPDATE
        )
        INSERT INTO import_intent_batches
            (intent_id, batch_key, batch_index, item_count, status, attempt_count, updated_at)
          SELECT $1, $2, $3, $4, 'PENDING', 0, NOW()
          FROM locked_intent
          ON CONFLICT (intent_id, batch_key) DO NOTHING
          RETURNING id, batch_key, batch_index, item_count, status`,
        [intentId, batch.batchKey, batch.batchIndex, batch.items.length, token],
      );

      if (insertRows.length === 0) {
        const fallback = await getBatchIfExists(intentId, batch.batchKey);
        if (fallback) {
          // A zero-row insert can mean either the batch already existed
          // (ON CONFLICT DO NOTHING, safe) or the lease check failed
          // (WHERE EXISTS returned false, we lost the lease). For batches
          // that are not yet CREATED or SKIPPED, verify we still hold the
          // lease before relying on the fallback record. If the lease was
          // lost, abort immediately.
          if (fallback.status !== "CREATED" && fallback.status !== "SKIPPED") {
            const leaseRows = await pool.query(
              `SELECT 1 FROM import_intents
                WHERE id = $1
                  AND finalizer_token = $2
                  AND finalizer_expires_at > NOW()
                LIMIT 1`,
              [intentId, token],
            );
            if (leaseRows.length === 0) {
              throw new Error(
                "Finalizer lease lost during batch insertion; aborting",
              );
            }
          }
          persistedBatches.push({
            batchIndex: batch.batchIndex,
            batchKey: batch.batchKey,
            status: fallback.status,
            connectorJobId: fallback.connector_job_id ?? null,
            itemCount: fallback.item_count,
            error: fallback.error ?? null,
          });
          if (fallback.status !== "CREATED" && fallback.status !== "SKIPPED") {
            allCreated = false;
            if (fallback.status === "FAILED") anyFailed = true;
          }
          continue;
        }
        throw new Error(
          `Batch insert returned no row for batch ${batch.batchIndex}`,
        );
      }

      // ── Step 6: Create connector import job with idempotency key ─────────
      const idempotencyKey = computeConnectorIdempotencyKey(
        intentId,
        batch.batchKey,
      );
      const connectorItems = batch.items.map((item) => ({
        externalId: item.externalId,
        payload: item.payload,
      }));

      let connectorJobId: string | null = null;
      let batchStatus = "CREATED";
      let batchError: string | null = null;

      try {
        const { callShopifyConnector } = await import("./shopify-connector");
        const response = await callShopifyConnector<{
          job: { id: string };
          created: boolean;
        }>({
          connectionId,
          channelSecret,
          path: "/api/mm/v1/imports",
          options: {
            method: "POST",
            body: {
              resource: resourceKey,
              items: connectorItems,
              idempotencyKey,
            },
            timeoutMs: 45_000,
          },
        });

        connectorJobId = response.job.id;
        await updateBatchCreated(
          intentId,
          batch.batchKey,
          connectorJobId,
          token,
        );
      } catch (connectorErr) {
        const status =
          connectorErr instanceof Error && "status" in connectorErr
            ? Number((connectorErr as { status?: number }).status)
            : 0;
        const message =
          connectorErr instanceof Error
            ? connectorErr.message
            : String(connectorErr);

        if (status === 409) {
          batchStatus = "FAILED";
          batchError = `Connector idempotency conflict: ${message}`;
          anyFailed = true;
          allCreated = false;
        } else {
          batchStatus = "FAILED";
          batchError = message;
          anyFailed = true;
          allCreated = false;
        }

        await updateBatchFailed(intentId, batch.batchKey, batchError, token);
      }

      persistedBatches.push({
        batchIndex: batch.batchIndex,
        batchKey: batch.batchKey,
        status: batchStatus,
        connectorJobId,
        itemCount: batch.items.length,
        error: batchError,
      });
    }

    // ── Step 7: Settle credits for delivered items (idempotent) ────────────
    const deliveredItems = persistedBatches
      .filter((b) => b.status === "CREATED")
      .flatMap(
        (b) =>
          batches
            .find((x) => x.batchKey === b.batchKey)
            ?.items.map((i) => ({
              externalId: i.externalId,
              status: "SUCCEEDED",
            })) ?? [],
      );

    let settlementSucceeded = true;
    if (deliveredItems.length > 0) {
      try {
        await settleOwnedItemCredits({
          userId,
          project,
          scope: {
            direction: "wp_to_shopify",
            resource: creditScopeFor(resourceKey),
          },
          reference: intentId,
          ledgerType: "IMPORT",
          description: `Credit deduction for ${resource.labelPlural} import: ${deliveredItems.length} items`,
          deliveredItemIds: deliveredItems.map((i) => i.externalId),
          totalItems: validItems.length,
        });
      } catch (settleErr) {
        settlementSucceeded = false;
        console.error("Failed to settle import credits", {
          intentId,
          error:
            settleErr instanceof Error ? settleErr.message : String(settleErr),
        });
      }
    }

    // ── Step 8: Transition intent status ───────────────────────────────────
    // Settlement failure must not silently produce JOBS_CREATED. Connector jobs
    // are already created (preserved in import_intent_batches), and a later
    // retry can settle credits against the same intent without duplicating
    // jobs because connector idempotency keys are deterministic.
    if (allCreated && !anyFailed && settlementSucceeded) {
      await markIntentJobsCreated(intentId, token);
      return {
        intentId,
        status: "JOBS_CREATED",
        batches: persistedBatches,
        skippedItems,
      };
    }

    await markIntentPartial(intentId, token);
    return {
      intentId,
      status: "PARTIAL",
      batches: persistedBatches,
      skippedItems,
    };
  } finally {
    try {
      await releaseFinalizerLeaseIfOwner(intentId, token);
    } catch {
      // Lease may have expired naturally — that's fine.
    }
  }
}

function chunkItems<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

async function getSnapshotForRun(runId: string): Promise<SnapshotRow | null> {
  const rows = await pool.query(
    `SELECT * FROM source_snapshots WHERE id = $1 LIMIT 1`,
    [runId],
  );
  return (rows[0] as SnapshotRow) ?? null;
}

async function getBatchIfExists(
  intentId: string,
  batchKey: string,
): Promise<{
  batch_key: string;
  status: string;
  connector_job_id: string | null;
  item_count: number;
  error: string | null;
} | null> {
  const rows = await pool.query(
    `SELECT batch_key, status, connector_job_id, item_count, error
       FROM import_intent_batches
      WHERE intent_id = $1 AND batch_key = $2
      LIMIT 1`,
    [intentId, batchKey],
  );
  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    batch_key: String(row.batch_key),
    status: String(row.status),
    connector_job_id: row.connector_job_id
      ? String(row.connector_job_id)
      : null,
    item_count: Number(row.item_count),
    error: row.error ? String(row.error) : null,
  };
}

async function updateBatchCreated(
  intentId: string,
  batchKey: string,
  connectorJobId: string,
  token: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intent_batches
        SET status = 'CREATED',
            connector_job_id = $2,
            updated_at = NOW()
      WHERE intent_id = $1
        AND batch_key = $2
        AND status <> 'CREATED'
        AND EXISTS (
          SELECT 1 FROM import_intents
           WHERE id = import_intent_batches.intent_id
             AND finalizer_token = $3
             AND finalizer_expires_at > NOW()
        )`,
    [intentId, connectorJobId, token],
  );
}

async function updateBatchFailed(
  intentId: string,
  batchKey: string,
  error: string,
  token: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intent_batches
        SET status = 'FAILED',
            error = $2,
            updated_at = NOW()
      WHERE intent_id = $1
        AND batch_key = $2
        AND status <> 'CREATED'
        AND EXISTS (
          SELECT 1 FROM import_intents
           WHERE id = import_intent_batches.intent_id
             AND finalizer_token = $3
             AND finalizer_expires_at > NOW()
        )`,
    [intentId, error, token],
  );
}

async function markIntentJobsCreated(
  intentId: string,
  token: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intents
        SET status = 'JOBS_CREATED',
            updated_at = NOW(),
            completed_at = NOW()
      WHERE id = $1
        AND finalizer_token = $2
        AND finalizer_expires_at > NOW()
        AND status = 'FINALIZING'`,
    [intentId, token],
  );
}

async function markIntentPartial(
  intentId: string,
  token: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intents
        SET status = 'PARTIAL',
            updated_at = NOW(),
            completed_at = NOW()
      WHERE id = $1
        AND finalizer_token = $2
        AND finalizer_expires_at > NOW()
        AND status = 'FINALIZING'`,
    [intentId, token],
  );
}

async function markIntentFailed(
  intentId: string,
  token: string,
  error: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intents
        SET status = 'FAILED',
            error = $2,
            updated_at = NOW(),
            completed_at = NOW()
      WHERE id = $1
        AND finalizer_token = $2
        AND finalizer_expires_at > NOW()
        AND status IN ('FINALIZING', 'INGESTING')`,
    [intentId, error],
  );
}

async function releaseFinalizerLeaseIfOwner(
  intentId: string,
  token: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intents
        SET finalizer_token = NULL,
            finalizer_expires_at = NULL,
            updated_at = NOW()
      WHERE id = $1
        AND finalizer_token = $2
        AND finalizer_expires_at > NOW()`,
    [intentId, token],
  );
}
