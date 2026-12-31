-- 030_add_current_batch_seq.sql
-- Add current_batch_seq column to source_snapshots used by export pipeline.
-- Idempotent — safe to re-run.

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS current_batch_seq INTEGER;