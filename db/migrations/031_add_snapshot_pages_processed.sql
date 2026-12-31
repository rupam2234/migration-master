ALTER TABLE source_snapshot_pages
ADD COLUMN IF NOT EXISTS processed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE source_snapshot_pages
ADD COLUMN IF NOT EXISTS processed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_source_snapshot_pages_processed
ON source_snapshot_pages (snapshot_id, processed, page_no);