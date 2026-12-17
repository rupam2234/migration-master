-- Track SQL migrations applied by scripts/apply-migration.mjs.
--
-- The filename is the migration identity and the checksum prevents an applied
-- migration from being edited later. The table is safe to create before the
-- first tracked migration because the runner uses CREATE TABLE IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
