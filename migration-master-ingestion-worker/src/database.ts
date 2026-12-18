import { neon } from "@neondatabase/serverless";

import type { IngestionWorkflowParams, IngestionWorkflowResult } from "./types";

export type IngestionCheckpoint = {
  nextChunk: number;
  status: string;
  totalPages: number;
  chunkSize: number;
};

export type ChunkCommit = {
  nextChunk: number;
  totalPages: number;
  totalItems: number;
};

export async function initializeIngestionRun(
  databaseUrl: string,
  params: IngestionWorkflowParams,
): Promise<void> {
  const sql = neon(databaseUrl);
  await sql`
    INSERT INTO ingestion_runs (
      id,
      user_id,
      project_id,
      direction,
      resource,
      source_host,
      source_url,
      status,
      total_pages,
      next_chunk,
      chunk_size
    ) VALUES (
      ${params.runId}::uuid,
      ${params.userId}::uuid,
      ${params.projectId},
      ${params.direction},
      ${params.resource},
      ${params.sourceHost},
      ${params.sourceUrl},
      'RUNNING',
      ${params.totalPages},
      0,
      10
    )
    ON CONFLICT (id) DO UPDATE SET
      status = CASE
        WHEN ingestion_runs.status IN ('COMPLETED', 'CANCEL_REQUESTED', 'FAILED')
          THEN ingestion_runs.status
        ELSE 'RUNNING'
      END,
      updated_at = NOW()
  `;
}

export async function readIngestionCheckpoint(
  databaseUrl: string,
  runId: string,
): Promise<IngestionCheckpoint> {
  const sql = neon(databaseUrl);
  const rows = await sql.query(
    `SELECT next_chunk, status, total_pages, chunk_size
       FROM ingestion_runs
      WHERE id = $1::uuid
      LIMIT 1`,
    [runId],
  );
  const row = rows[0];
  if (!row) throw new Error("Ingestion run not found");
  return {
    nextChunk: Number(row.next_chunk),
    status: String(row.status),
    totalPages: Number(row.total_pages),
    chunkSize: Number(row.chunk_size),
  };
}

export async function commitIngestionChunk(input: {
  databaseUrl: string;
  runId: string;
  chunkNumber: number;
  payloadKey: string;
  payloadChecksum: string;
  pages: Array<{ pageNumber: number; itemCount: number }>;
}): Promise<ChunkCommit> {
  const sql = neon(input.databaseUrl);
  const pageRows = JSON.stringify(
    input.pages.map((page) => ({
      page_number: page.pageNumber,
      item_count: page.itemCount,
    })),
  );
  const rows = await sql`
    WITH advanced AS (
       UPDATE ingestion_runs
          SET next_chunk = ${input.chunkNumber + 1},
              updated_at = NOW()
        WHERE id = ${input.runId}::uuid
          AND status = 'RUNNING'
          AND next_chunk IN (${input.chunkNumber}, ${input.chunkNumber + 1})
        RETURNING next_chunk, total_pages
     ), committed AS (
       INSERT INTO ingestion_page_commits (
         run_id,
         page_number,
         chunk_number,
         item_count,
         payload_storage,
         payload_key,
         payload_checksum
       )
       SELECT ${input.runId}::uuid,
              page.page_number,
              ${input.chunkNumber},
              page.item_count,
              'neon_object_storage',
              ${input.payloadKey},
              ${input.payloadChecksum}
         FROM jsonb_to_recordset(${pageRows}::jsonb)
              AS page(page_number INTEGER, item_count INTEGER)
        CROSS JOIN advanced
       ON CONFLICT (run_id, page_number) DO UPDATE SET
         chunk_number = EXCLUDED.chunk_number,
         item_count = EXCLUDED.item_count,
         payload_storage = EXCLUDED.payload_storage,
         payload_key = EXCLUDED.payload_key,
         payload_checksum = EXCLUDED.payload_checksum,
         committed_at = NOW()
       RETURNING item_count
     )
     SELECT advanced.next_chunk,
            advanced.total_pages,
            COALESCE(SUM(committed.item_count), 0)::integer AS total_items
       FROM advanced
       LEFT JOIN committed ON TRUE
      GROUP BY advanced.next_chunk, advanced.total_pages
  `;
  const row = rows[0];
  if (!row) throw new Error("Ingestion run is not accepting chunks");
  return {
    nextChunk: Number(row.next_chunk),
    totalPages: Number(row.total_pages),
    totalItems: Number(row.total_items),
  };
}

export async function requestIngestionCancellation(
  databaseUrl: string,
  runId: string,
): Promise<boolean> {
  const sql = neon(databaseUrl);
  const rows = await sql.query(
    `UPDATE ingestion_runs
        SET status = 'CANCEL_REQUESTED',
            updated_at = NOW()
      WHERE id = $1::uuid
        AND status IN ('QUEUED', 'RUNNING', 'PAUSED')
      RETURNING id`,
    [runId],
  );
  return rows.length > 0;
}

export async function readIngestionVerification(input: {
  databaseUrl: string;
  runId: string;
}): Promise<{
  committedPages: number;
  totalItems: number;
  checksumSeed: string;
}> {
  const sql = neon(input.databaseUrl);
  const rows = await sql.query(
    `SELECT COUNT(pc.page_number)::integer AS committed_pages,
            COALESCE(SUM(pc.item_count), 0)::integer AS total_items,
            COALESCE(
              string_agg(
                pc.payload_checksum,
                ',' ORDER BY pc.chunk_number, pc.page_number
              ),
              ''
            ) AS checksum_seed
       FROM ingestion_page_commits pc
      WHERE pc.run_id = $1::uuid`,
    [input.runId],
  );
  const row = rows[0];
  if (!row) throw new Error("Ingestion verification failed");
  return {
    committedPages: Number(row.committed_pages),
    totalItems: Number(row.total_items),
    checksumSeed: String(row.checksum_seed),
  };
}

export async function completeIngestionRun(input: {
  databaseUrl: string;
  runId: string;
  totalItems: number;
  checksum: string;
  payloadPrefix: string;
}): Promise<IngestionWorkflowResult> {
  const sql = neon(input.databaseUrl);
  const rows = await sql.query(
    `WITH verified AS (
       SELECT r.id,
              r.user_id,
              r.project_id,
              r.direction,
              r.resource,
              r.total_pages,
              COUNT(pc.page_number)::integer AS committed_pages,
              COALESCE(SUM(pc.item_count), 0)::integer AS committed_items
         FROM ingestion_runs r
         LEFT JOIN ingestion_page_commits pc ON pc.run_id = r.id
        WHERE r.id = $1::uuid
          AND r.status = 'RUNNING'
          AND r.next_chunk = CEIL(r.total_pages::numeric / r.chunk_size)
        GROUP BY r.id
     ), snapshot AS (
       INSERT INTO ingestion_snapshots (
         run_id, user_id, project_id, direction, resource, version, status,
         total_pages, total_items, payload_storage, payload_prefix, checksum,
         verified_at
       )
       SELECT id, user_id, project_id, direction, resource, 1, 'READY',
              total_pages, committed_items, 'neon_object_storage', $2, $3, NOW()
         FROM verified
        WHERE committed_pages = total_pages
          AND committed_items = $4::integer
       ON CONFLICT (run_id, version) DO UPDATE SET
         status = 'READY',
         total_pages = EXCLUDED.total_pages,
         total_items = EXCLUDED.total_items,
         payload_storage = EXCLUDED.payload_storage,
         payload_prefix = EXCLUDED.payload_prefix,
         checksum = EXCLUDED.checksum,
         verified_at = NOW(),
         error = NULL
       RETURNING id, total_items
     ), completed AS (
       UPDATE ingestion_runs r
          SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW()
         FROM snapshot
        WHERE r.id = $1::uuid
       RETURNING r.completed_at
     )
     SELECT snapshot.id, completed.completed_at, snapshot.total_items
       FROM snapshot
       JOIN completed ON TRUE`,
    [input.runId, input.payloadPrefix, input.checksum, input.totalItems],
  );
  const row = rows[0];
  if (!row) throw new Error("Ingestion snapshot verification failed");
  return {
    runId: input.runId,
    initializedAt: new Date().toISOString(),
    completedAt: new Date(row.completed_at).toISOString(),
    snapshotId: String(row.id),
    totalItems: Number(row.total_items),
  };
}
