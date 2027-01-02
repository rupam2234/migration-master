-- Make import_intents.run_id nullable so the intent can be created in PENDING
-- state before the ingestion run ID is assigned.
--
-- The import route creates the intent first (durable, idempotent), then starts
-- the ingestion run and persists its runId in a second step. run_id must be
-- nullable to allow this two-step process.
--
-- Additive and idempotent — safe to re-run.

ALTER TABLE import_intents
    ALTER COLUMN run_id DROP NOT NULL;
