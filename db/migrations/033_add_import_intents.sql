-- 033_add_import_intents.sql
-- Async Direct API Import orchestration state.
--
-- Adds import_intents (durable merchant import requests) and
-- import_intent_batches (per-batch connector job records) to support
-- decoupled ingestion-to-Job creation for WooCommerce -> Shopify import.
--
-- Additive and idempotent — safe to re-run. No existing tables or data are
-- modified. No raw credentials are stored; only connection UUIDs.

CREATE TABLE IF NOT EXISTS import_intents (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    project_id             TEXT NOT NULL,
    connection_id          UUID NOT NULL,
    destination_connection_id UUID NOT NULL,
    resource               TEXT NOT NULL,
    run_id                 UUID NOT NULL REFERENCES ingestion_runs(id),
    selected_ids           JSONB NOT NULL DEFAULT '[]',
    inventory_location_id  TEXT,
    client_idempotency_key TEXT NOT NULL,
    request_hash           TEXT NOT NULL,
    status                 TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','INGESTING','FINALIZING','JOBS_CREATED','PARTIAL','FAILED')),
    error                  TEXT,
    finalizer_token        TEXT,
    finalizer_expires_at   TIMESTAMPTZ,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_import_intents_run ON import_intents(run_id);
CREATE INDEX IF NOT EXISTS idx_import_intents_user_project
    ON import_intents(user_id, project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_intents_status_updated
    ON import_intents(status, updated_at);
-- Full retention period uniqueness across all statuses, including completed.
-- Prevents a client from reusing an idempotency key for a different request.
CREATE UNIQUE INDEX IF NOT EXISTS uq_import_intents_client_full
    ON import_intents(user_id, project_id, resource, client_idempotency_key);

-- Per-batch connector job records, normalized for durable retry.
-- Replaces an in-memory JSONB snapshot with queryable, individually locked rows.
CREATE TABLE IF NOT EXISTS import_intent_batches (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    intent_id        UUID NOT NULL REFERENCES import_intents(id) ON DELETE CASCADE,
    batch_key        TEXT NOT NULL,
    batch_index      INTEGER NOT NULL CHECK (batch_index >= 0),
    item_count       INTEGER NOT NULL CHECK (item_count > 0),
    connector_job_id UUID,
    status           TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','CREATED','FAILED','SKIPPED')),
    attempt_count    INTEGER NOT NULL DEFAULT 0,
    error            TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_intent_batches_intent_status
    ON import_intent_batches(intent_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_import_intent_batches_intent_key
    ON import_intent_batches(intent_id, batch_key);
