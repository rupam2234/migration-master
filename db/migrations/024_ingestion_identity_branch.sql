-- Ingestion branches are not replicas of the SaaS users table. The user ID is
-- still a UUID identity supplied by the authenticated SaaS, but a development
-- ingestion branch must not require that branch to contain a copy of every SaaS
-- user row before a run can be recorded.
--
-- Migration 023 added the FK and is already applied, so this follow-up is
-- additive to the migration history and leaves the UUID column and index in
-- place while removing only the cross-branch referential constraint.

ALTER TABLE ingestion_runs
    DROP CONSTRAINT IF EXISTS ingestion_runs_user_id_fkey;
