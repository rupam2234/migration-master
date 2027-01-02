-- 028_drop_redundant_export_tables.sql
-- Drop legacy export pipeline tables that are fully replaced by source_snapshots.
-- Safe because export_pipeline_jobs is empty (verified 0 rows) and
-- source_snapshots holds all canonical migration data.

-- Drop in dependency order: children first
DROP TABLE IF EXISTS export_job_parts CASCADE;
DROP TABLE IF EXISTS export_job_batches CASCADE;
DROP TABLE IF EXISTS export_pipeline_jobs CASCADE;

-- Remove any indexes that referenced these tables (they're dropped with CASCADE,
-- but being explicit about cleanup)
DROP INDEX IF EXISTS idx_export_pipeline_jobs_user;
DROP INDEX IF EXISTS idx_export_pipeline_jobs_status;