-- Preserve the owner and normalized source identity for resumable ingestion.
--
-- Migration 022 created the ingestion tables before the first WordPress posts
-- vertical slice. These columns are additive so the already-applied migration
-- remains immutable and existing rows remain valid.

ALTER TABLE ingestion_runs
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE ingestion_runs
    ADD COLUMN IF NOT EXISTS source_url TEXT;

CREATE INDEX IF NOT EXISTS idx_ingestion_runs_user
    ON ingestion_runs (user_id, created_at DESC);
