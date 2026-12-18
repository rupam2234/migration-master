/**
 * Read-only production/dev schema verification.
 *
 * Confirms that every migration file is recorded with its current checksum and
 * that the critical application objects exist. This script never writes data.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { loadDatabaseEnv } from "./db-env.mjs";

loadDatabaseEnv();

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required");
}

const sql = neon(process.env.DATABASE_URL);
const migrationsDir = path.join(process.cwd(), "db", "migrations");
const migrationFiles = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

const expectedTables = [
  "users",
  "export_pipeline_jobs",
  "export_job_batches",
  "export_job_parts",
  "source_snapshots",
  "source_snapshot_pages",
  "resource_counts",
  "estimate_runs",
  "user_credit_balances",
  "credit_ledger",
  "payment_transactions",
  "credit_coupons",
  "credit_coupon_redemptions",
  "exported_item_ownership",
  "ingestion_runs",
  "ingestion_page_commits",
  "ingestion_snapshots",
  "schema_migrations",
];

const expectedColumns = {
  export_pipeline_jobs: [
    "current_batch_seq",
    "resource_label",
    "payment_transaction_id",
    "coupon_code",
    "coupon_percent",
    "snapshot_id",
    "processed_items",
  ],
  export_job_batches: ["processed_at"],
  users: ["country_code", "is_indian"],
  credit_ledger: [
    "description",
    "payment_method",
    "payment_provider",
    "transaction_id",
    "payment_status",
  ],
  payment_transactions: [
    "transaction_id",
    "coupon_id",
    "coupon_code",
    "original_amount_usd",
    "original_amount_inr",
    "discount_amount_usd",
    "discount_amount_inr",
    "is_free",
  ],
  credit_coupons: ["allowed_user_id"],
  ingestion_runs: ["user_id", "source_url"],
};

const expectedIndexes = [
  "uq_export_pipeline_jobs_active_resource",
  "idx_export_pipeline_jobs_queue",
  "idx_export_pipeline_jobs_snapshot",
  "idx_export_pipeline_jobs_cleanup",
  "idx_export_pipeline_jobs_payment_transaction",
  "idx_payment_transactions_coupon",
  "idx_payment_transactions_transaction",
  "idx_payment_transactions_status",
  "idx_payment_transactions_user",
  "idx_credit_coupon_redemptions_coupon_status",
  "idx_credit_coupon_redemptions_user_status",
  "idx_credit_coupons_allowed_user",
  "idx_credit_ledger_user",
  "idx_source_snapshots_expiry",
  "idx_resource_counts_fetched_at",
  "idx_ingestion_runs_project",
  "idx_ingestion_runs_status",
  "idx_ingestion_runs_user",
  "idx_ingestion_page_commits_chunk",
  "uq_ingestion_snapshots_published",
  "idx_ingestion_snapshots_run",
];

const failures = [];
function check(label, condition, detail = "") {
  if (condition) {
    console.log(`ok  ${label}${detail ? ` (${detail})` : ""}`);
    return;
  }
  failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
  console.error(`FAIL ${label}${detail ? ` (${detail})` : ""}`);
}

const tableRows = await sql.query(
  `SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
);
const tables = new Set(tableRows.map((row) => row.table_name));
for (const table of expectedTables) {
  check(`table ${table}`, tables.has(table));
}

const columnRows = await sql.query(
  `SELECT table_name, column_name FROM information_schema.columns
   WHERE table_schema = 'public'`,
);
const columns = new Set(
  columnRows.map((row) => `${row.table_name}.${row.column_name}`),
);
for (const [table, tableColumns] of Object.entries(expectedColumns)) {
  for (const column of tableColumns) {
    check(`column ${table}.${column}`, columns.has(`${table}.${column}`));
  }
}

const indexRows = await sql.query(
  `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
);
const indexes = new Set(indexRows.map((row) => row.indexname));
for (const index of expectedIndexes) {
  check(`index ${index}`, indexes.has(index));
}

const trackingRows = await sql.query(
  `SELECT filename, checksum FROM schema_migrations ORDER BY filename`,
);
const tracked = new Map(
  trackingRows.map((row) => [row.filename, row.checksum]),
);
for (const file of migrationFiles) {
  const normalizedContents = readFileSync(
    path.join(migrationsDir, file),
    "utf8",
  ).replace(/\r\n/g, "\n");
  const expectedChecksum = createHash("sha256")
    .update(normalizedContents, "utf8")
    .digest("hex");
  const trackedChecksum = tracked.get(file);
  check(
    `migration ${file}`,
    trackedChecksum === expectedChecksum,
    !trackedChecksum
      ? "not recorded"
      : trackedChecksum === expectedChecksum
        ? "checksum verified"
        : "checksum differs",
  );
}

const statusConstraintRows = await sql.query(
  `SELECT pg_get_constraintdef(oid) AS definition
   FROM pg_constraint
   WHERE conname = 'export_pipeline_jobs_status_check'`,
);
const statusConstraint = statusConstraintRows[0]?.definition ?? "";
check(
  "export job status supports QUEUED",
  statusConstraint.includes("QUEUED"),
  statusConstraint,
);

if (failures.length) {
  throw new Error(
    `Schema verification failed:\n${failures.map((f) => `- ${f}`).join("\n")}`,
  );
}

console.log(
  `Schema verification passed: ${migrationFiles.length} migrations and ${expectedTables.length} critical tables.`,
);
