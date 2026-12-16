-- Track the exact number of source records successfully exported by each job.
-- part_count is the number of generated download files and must not be used as
-- an item count (one part can contain up to 150 records).

ALTER TABLE export_pipeline_jobs
  ADD COLUMN IF NOT EXISTS processed_items INTEGER NOT NULL DEFAULT 0;

-- Backfill existing jobs with the best count available before this counter
-- existed. Completed jobs exported their full selection. For interrupted jobs,
-- processed batches contain at most 150 records each, so cap the estimate at
-- the job's total item count.
UPDATE export_pipeline_jobs
SET processed_items = CASE
  WHEN status = 'READY' THEN total_items
  ELSE LEAST(total_items, processed_batches * 150)
END
WHERE processed_items = 0;
