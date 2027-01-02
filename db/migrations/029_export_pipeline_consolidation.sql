-- 029_export_pipeline_consolidation.sql
-- Update source_snapshots CHECK constraint to allow export pipeline statuses,
-- and create source_snapshot_parts table as replacement for export_job_parts.
-- Idempotent — safe to re-run.

-- Expand the CHECK constraint on source_snapshots.status to include all
-- pipeline statuses used by export-pipeline.ts:
--   FETCHING, PROCESSING, READY, FAILED, QUEUED, PAID
ALTER TABLE source_snapshots DROP CONSTRAINT IF EXISTS source_snapshots_status_check;
ALTER TABLE source_snapshots
    ADD CONSTRAINT source_snapshots_status_check
    CHECK (status IN ('FETCHING', 'PROCESSING', 'READY', 'FAILED', 'QUEUED', 'PAID'));

-- Create source_snapshot_parts as replacement for export_job_parts
-- Stores per-batch artifact files (WXR/CSV outputs) for download.
CREATE TABLE IF NOT EXISTS source_snapshot_parts (
    snapshot_id UUID NOT NULL REFERENCES source_snapshots (id) ON DELETE CASCADE,
    part_number INTEGER NOT NULL,
    filename    TEXT NOT NULL,
    content     TEXT NOT NULL,
    size_bytes  INTEGER NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (snapshot_id, part_number)
);

CREATE INDEX IF NOT EXISTS idx_source_snapshot_parts_snapshot
    ON source_snapshot_parts (snapshot_id);