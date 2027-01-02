import pool from "@/lib/db";
import { finalizeImportIntent } from "@/lib/import-finalize";
import { readIngestionRunStatus } from "@/lib/import-finalize";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 300;

const RECOVERY_BATCH_SIZE = Number(process.env.RECOVERY_BATCH_SIZE ?? "25");

const RECOVERY_STALE_MINUTES = Number(
  process.env.RECOVERY_STALE_MINUTES ?? "30",
);

/**
 * Authenticate scheduled recovery requests.
 *
 * Native Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
 * We also accept `x-recovery-secret` for backward compatibility with any
 * existing internal callers. The secret is never sent to the browser.
 */
export function authenticate(
  req: NextRequest,
): { ok: true } | { ok: false; status: number; message: string } {
  const authHeader = req.headers.get("authorization")?.trim();
  const cronSecret = process.env.CRON_SECRET;

  if (authHeader && cronSecret) {
    const bearer = `Bearer ${cronSecret}`;
    if (authHeader === bearer) {
      return { ok: true };
    }
    return { ok: false, status: 401, message: "Unauthorized" };
  }

  // Fallback to x-recovery-secret for internal callers.
  const secret = req.headers.get("x-recovery-secret")?.trim();
  const recoverySecret = process.env.RECOVERY_SECRET;
  if (!secret || !recoverySecret || secret !== recoverySecret) {
    return { ok: false, status: 401, message: "Unauthorized" };
  }
  return { ok: true };
}

async function markIntentFailedNoLease(
  intentId: string,
  error: string,
): Promise<void> {
  await pool.query(
    `UPDATE import_intents
        SET status = 'FAILED',
            error = $2,
            updated_at = NOW(),
            completed_at = NOW()
      WHERE id = $1
        AND status IN ('INGESTING', 'FINALIZING')`,
    [intentId, error],
  );
}

async function processIngestingIntent(
  intent: {
    id: string;
    user_id: string;
    project_id: string;
    run_id: string;
    resource: string;
    connection_id: string;
    selected_ids: unknown;
    destination_connection_id: string;
  },
  channelSecret: string,
): Promise<{ processed: boolean; skipped: boolean; error: string | null }> {
  const runId = String(intent.run_id);

  let runStatus: { status: string; notFound: boolean };
  try {
    runStatus = await readIngestionRunStatus(runId);
  } catch (lookupErr) {
    // Temporary lookup failure (network, auth, server error). Leave the intent
    // recoverable — do not mark it failed.
    return {
      processed: false,
      skipped: false,
      error: `Unable to read ingestion run status: ${
        lookupErr instanceof Error ? lookupErr.message : String(lookupErr)
      }`,
    };
  }

  const ingestionStatus = runStatus.status;

  // NOT_FOUND: the Worker has no record of this run. Do not treat as confirmed
  // failure — the run may have been accepted but not yet visible, or the start
  // request may have timed out before the Worker recorded it. Leave the intent
  // INGESTING so a later retry can re-check.
  if (runStatus.notFound) {
    return {
      processed: false,
      skipped: true,
      error: null,
    };
  }

  if (ingestionStatus === "COMPLETED") {
    const selectedIds = Array.isArray(intent.selected_ids)
      ? intent.selected_ids
      : [];
    await finalizeImportIntent({
      intentId: String(intent.id),
      userId: String(intent.user_id),
      project: String(intent.project_id),
      runId,
      resourceKey: String(intent.resource),
      selectedIds,
      connectionId: String(intent.connection_id),
      channelSecret,
    });
    return { processed: true, skipped: false, error: null };
  }

  if (ingestionStatus === "FAILED" || ingestionStatus === "CANCELLED") {
    await markIntentFailedNoLease(
      String(intent.id),
      `Ingestion run terminated with status: ${ingestionStatus}`,
    );
    return { processed: true, skipped: false, error: null };
  }

  return { processed: false, skipped: true, error: null };
}

async function processFinalizingIntent(
  intent: {
    id: string;
    user_id: string;
    project_id: string;
    run_id: string;
    resource: string;
    connection_id: string;
    selected_ids: unknown;
    destination_connection_id: string;
  },
  channelSecret: string,
): Promise<{ processed: boolean; skipped: boolean; error: string | null }> {
  const leaseRows = await pool.query(
    `SELECT 1 FROM import_intents
      WHERE id = $1
        AND finalizer_token IS NOT NULL
        AND finalizer_expires_at > NOW()
      LIMIT 1`,
    [String(intent.id)],
  );
  if (leaseRows.length > 0) {
    return { processed: false, skipped: true, error: null };
  }

  const selectedIds = Array.isArray(intent.selected_ids)
    ? intent.selected_ids
    : [];
  await finalizeImportIntent({
    intentId: String(intent.id),
    userId: String(intent.user_id),
    project: String(intent.project_id),
    runId: String(intent.run_id),
    resourceKey: String(intent.resource),
    selectedIds,
    connectionId: String(intent.connection_id),
    channelSecret,
  });
  return { processed: true, skipped: false, error: null };
}

async function handleRecovery(req: NextRequest): Promise<NextResponse> {
  const auth = authenticate(req);
  if (!auth.ok) {
    return NextResponse.json(
      { message: auth.message },
      { status: auth.status },
    );
  }

  const destRows = await pool.query(
    `SELECT id, destination_credentials
       FROM migration_connections
      WHERE source_platform = 'WordPress' AND destination_platform = 'Shopify'
        AND destination_status = 'CONNECTED'
      LIMIT 1`,
  );
  const destination = destRows[0];
  const channelSecret = destination?.destination_credentials?.channelSecret;
  if (typeof channelSecret !== "string") {
    return NextResponse.json(
      { message: "No connected Shopify import channel available" },
      { status: 503 },
    );
  }

  const stalenessThreshold = `INTERVAL '${RECOVERY_STALE_MINUTES} minutes'`;

  const ingestingRows = await pool.query(
    `SELECT id, user_id, project_id, run_id, resource, connection_id,
            selected_ids, destination_connection_id
       FROM import_intents
      WHERE status = 'INGESTING'
        AND updated_at < NOW() - ${stalenessThreshold}
      ORDER BY updated_at ASC
      LIMIT $1`,
    [RECOVERY_BATCH_SIZE],
  );

  const finalizingRows = await pool.query(
    `SELECT id, user_id, project_id, run_id, resource, connection_id,
            selected_ids, destination_connection_id
       FROM import_intents
      WHERE status = 'FINALIZING'
        AND (finalizer_token IS NULL OR finalizer_expires_at < NOW())
      ORDER BY updated_at ASC
      LIMIT $1`,
    [RECOVERY_BATCH_SIZE],
  );

  const results: Array<{
    intentId: string;
    status: string;
    action: string;
    error: string | null;
  }> = [];

  let ingestingProcessed = 0;
  let ingestingSkipped = 0;
  let finalizingProcessed = 0;
  let finalizingSkipped = 0;

  for (const intent of ingestingRows) {
    try {
      const result = await processIngestingIntent(
        intent as {
          id: string;
          user_id: string;
          project_id: string;
          run_id: string;
          resource: string;
          connection_id: string;
          selected_ids: unknown;
          destination_connection_id: string;
        },
        channelSecret,
      );
      if (result.error) {
        results.push({
          intentId: String(intent.id),
          status: "INGESTING",
          action: "error",
          error: result.error,
        });
      } else if (result.skipped) {
        ingestingSkipped += 1;
        results.push({
          intentId: String(intent.id),
          status: "INGESTING",
          action: "skipped",
          error: null,
        });
      } else {
        ingestingProcessed += 1;
        results.push({
          intentId: String(intent.id),
          status: "INGESTING",
          action: "finalized",
          error: null,
        });
      }
    } catch (err) {
      console.error("Recovery failed for INGESTING intent", {
        intentId: String(intent.id),
        error: err instanceof Error ? err.message : String(err),
      });
      results.push({
        intentId: String(intent.id),
        status: "INGESTING",
        action: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const intent of finalizingRows) {
    try {
      const result = await processFinalizingIntent(
        intent as {
          id: string;
          user_id: string;
          project_id: string;
          run_id: string;
          resource: string;
          connection_id: string;
          selected_ids: unknown;
          destination_connection_id: string;
        },
        channelSecret,
      );
      if (result.error) {
        results.push({
          intentId: String(intent.id),
          status: "FINALIZING",
          action: "error",
          error: result.error,
        });
      } else if (result.skipped) {
        finalizingSkipped += 1;
        results.push({
          intentId: String(intent.id),
          status: "FINALIZING",
          action: "skipped",
          error: null,
        });
      } else {
        finalizingProcessed += 1;
        results.push({
          intentId: String(intent.id),
          status: "FINALIZING",
          action: "re-finalized",
          error: null,
        });
      }
    } catch (err) {
      console.error("Recovery failed for FINALIZING intent", {
        intentId: String(intent.id),
        error: err instanceof Error ? err.message : String(err),
      });
      results.push({
        intentId: String(intent.id),
        status: "FINALIZING",
        action: "error",
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json({
    recovered: ingestingProcessed + finalizingProcessed,
    skipped: ingestingSkipped + finalizingSkipped,
    errors: results.filter((r) => r.error !== null).length,
    batchSize: RECOVERY_BATCH_SIZE,
    staleMinutes: RECOVERY_STALE_MINUTES,
    results,
  });
}

export async function GET(req: NextRequest) {
  return handleRecovery(req);
}

export async function POST(req: NextRequest) {
  return handleRecovery(req);
}
