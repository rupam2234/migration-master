-- Cloudflare source-ingestion state.
--
-- The SaaS remains the control plane and Neon remains the durable source of
-- truth. Cloudflare Workflows own background execution and resumable step
-- state, while these tables record application-owned progress and allow page
-- commits and snapshot publication to be idempotent.
--
-- Additive and idempotent. No existing snapshot data is deleted.

CREATE TABLE IF NOT EXISTS ingestion_runs (
    id                  UUID PRIMARY KEY,
    project_id          TEXT NOT NULL,
    direction           TEXT NOT NULL
                        CHECK (direction IN ('shopify_to_wp', 'wp_to_shopify')),
    resource            TEXT NOT NULL,
    source_host         TEXT,
    status              TEXT NOT NULL DEFAULT 'QUEUED'
                        CHECK (status IN ('QUEUED', 'RUNNING', 'PAUSED',
                                          'CANCEL_REQUESTED', 'FAILED', 'COMPLETED')),
    total_pages         INTEGER NOT NULL CHECK (total_pages > 0),
    next_chunk          INTEGER NOT NULL DEFAULT 0 CHECK (next_chunk >= 0),
    chunk_size          INTEGER NOT NULL DEFAULT 10 CHECK (chunk_size > 0),
    workflow_instance_id TEXT,
    error               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ingestion_runs_project
    ON ingestion_runs (project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ingestion_runs_status
    ON ingestion_runs (status, updated_at);

-- One idempotent commit per run and source page. A retried chunk can safely
-- overwrite the same page without creating duplicate records.
CREATE TABLE IF NOT EXISTS ingestion_page_commits (
    run_id              UUID NOT NULL REFERENCES ingestion_runs(id) ON DELETE CASCADE,
    page_number         INTEGER NOT NULL CHECK (page_number > 0),
    chunk_number        INTEGER NOT NULL CHECK (chunk_number >= 0),
    item_count          INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
    payload_storage     TEXT NOT NULL DEFAULT 'neon_object_storage'
                        CHECK (payload_storage IN ('neon_object_storage', 'r2')),
    payload_key         TEXT,
    payload_checksum    TEXT,
    committed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (run_id, page_number)
);

CREATE INDEX IF NOT EXISTS idx_ingestion_page_commits_chunk
    ON ingestion_page_commits (run_id, chunk_number);

-- Versioned snapshots allow a replacement to be built and verified before it
-- becomes the published snapshot. Only one snapshot per owner/resource may be
-- published at a time.
CREATE TABLE IF NOT EXISTS ingestion_snapshots (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id              UUID NOT NULL REFERENCES ingestion_runs(id) ON DELETE CASCADE,
    user_id             TEXT NOT NULL,
    project_id          TEXT NOT NULL,
    direction           TEXT NOT NULL
                        CHECK (direction IN ('shopify_to_wp', 'wp_to_shopify')),
    resource            TEXT NOT NULL,
    version             INTEGER NOT NULL CHECK (version > 0),
    status              TEXT NOT NULL DEFAULT 'BUILDING'
                        CHECK (status IN ('BUILDING', 'READY', 'PUBLISHED',
                                          'SUPERSEDED', 'FAILED')),
    total_pages         INTEGER NOT NULL DEFAULT 0 CHECK (total_pages >= 0),
    total_items         INTEGER NOT NULL DEFAULT 0 CHECK (total_items >= 0),
    payload_storage     TEXT NOT NULL DEFAULT 'neon_object_storage'
                        CHECK (payload_storage IN ('neon_object_storage', 'r2')),
    payload_prefix      TEXT,
    checksum            TEXT,
    error               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at         TIMESTAMPTZ,
    published_at        TIMESTAMPTZ,
    expires_at          TIMESTAMPTZ,
    UNIQUE (run_id, version)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ingestion_snapshots_published
    ON ingestion_snapshots (user_id, project_id, direction, resource)
    WHERE status = 'PUBLISHED';

CREATE INDEX IF NOT EXISTS idx_ingestion_snapshots_run
    ON ingestion_snapshots (run_id, version);

-- updated_at is maintained explicitly by application UPDATE statements.
