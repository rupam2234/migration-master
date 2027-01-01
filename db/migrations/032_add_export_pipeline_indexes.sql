-- 032_add_export_pipeline_indexes.sql
-- Add indexes for export pipeline query performance.
-- Idempotent — safe to re-run.

-- Index for getActiveExportJob() and getStats() queries on source_snapshots
-- Filters by user_id, project, direction, resource, status
CREATE INDEX IF NOT EXISTS idx_source_snapshots_user_project_direction_resource_status
    ON source_snapshots (user_id, project, direction, resource, status);

-- Index for claimNextBatch() queries on source_snapshot_pages
-- Filters by snapshot_id and processed status, orders by page_number
CREATE INDEX IF NOT EXISTS idx_source_snapshot_pages_snapshot_processed_page
    ON source_snapshot_pages (snapshot_id, processed, page_number);

-- Index for export pipeline job lookups by user
CREATE INDEX IF NOT EXISTS idx_source_snapshots_user_id
    ON source_snapshots (user_id);

-- Index for status-based queries on source_snapshots
CREATE INDEX IF NOT EXISTS idx_source_snapshots_status
    ON source_snapshots (status);
