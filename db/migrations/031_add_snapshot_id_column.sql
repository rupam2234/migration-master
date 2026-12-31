-- 031_add_snapshot_id_column.sql
-- Add snapshot_id column to source_snapshots so export jobs can reference
-- the source snapshot they were seeded from.
-- Idempotent — safe to re-run.

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS snapshot_id UUID
REFERENCES source_snapshots (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_source_snapshots_snapshot_id
    ON source_snapshots (snapshot_id);