-- 027_consolidate_export_pipeline.sql
-- Add missing columns to source_snapshots so it can hold all data from
-- export_pipeline_jobs, allowing us to consolidate the two tables.
-- Idempotent — safe to re-run.

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS total_batches INTEGER NOT NULL DEFAULT 0;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS uploaded_batches INTEGER NOT NULL DEFAULT 0;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS processed_batches INTEGER NOT NULL DEFAULT 0;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS part_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS resource_label TEXT;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS cfg JSONB;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS payment_transaction_id BIGINT
REFERENCES payment_transactions(id) ON DELETE SET NULL;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS coupon_code TEXT;

ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS coupon_percent INTEGER;

-- Create index for user lookups (matches export_pipeline_jobs pattern)
CREATE INDEX IF NOT EXISTS idx_source_snapshots_user
ON source_snapshots (user_id, project, created_at DESC);

-- Create index for status lookups (matches export_pipeline_jobs pattern)
CREATE INDEX IF NOT EXISTS idx_source_snapshots_status
ON source_snapshots (status, updated_at);

-- Add processed_items column to source_snapshots (was on export_pipeline_jobs)
ALTER TABLE source_snapshots
ADD COLUMN IF NOT EXISTS processed_items INTEGER NOT NULL DEFAULT 0;

-- Backfill processed_items from total_items for existing READY snapshots
UPDATE source_snapshots
SET processed_items = total_items
WHERE status = 'READY' AND processed_items = 0;

-- Backfill processed_items for incomplete snapshots based on total_pages
UPDATE source_snapshots
SET processed_items = LEAST(total_items, total_pages * page_size)
WHERE status <> 'READY' AND processed_items = 0 AND total_pages > 0 AND page_size > 0;