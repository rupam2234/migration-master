/**
 * Applies SQL files from db/migrations in filename order and records each
 * completed file in schema_migrations.
 *
 * Checksums prevent an already-applied migration from being edited silently.
 * Existing databases without tracking metadata can be baselined explicitly:
 *   node scripts/apply-migration.mjs --baseline-through=020
 * Baseline mode records migration files through the named cutoff without
 * replaying their SQL, but only when the expected legacy schema is already
 * present. Later migrations, including the tracking migration, still apply
 * normally. New databases always apply every migration from scratch.
 *
 * Usage:
 *   DATABASE_URL=... node scripts/apply-migration.mjs
 *   node --env-file=.env scripts/apply-migration.mjs
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";
import { loadDatabaseEnv } from "./db-env.mjs";

loadDatabaseEnv();

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  console.error("DATABASE_URL is required (pass --env-file=.env)");
  process.exit(1);
}

const sql = neon(databaseUrl);
const migrationsDir = path.join(process.cwd(), "db", "migrations");
const files = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();
const baselineArgument = process.argv.find((argument) =>
  argument.startsWith("--baseline-through="),
);
const baselineThrough = baselineArgument?.split("=", 2)[1] ?? null;

if (files.length === 0) {
  console.log("No migrations found.");
  process.exit(0);
}

function checksum(contents) {
  const normalized = Buffer.from(contents)
    .toString("utf8")
    .replace(/\r\n/g, "\n");
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

const legacyTables = [
  "users",
  "export_pipeline_jobs",
  "source_snapshots",
  "resource_counts",
  "user_credit_balances",
  "credit_ledger",
  "payment_transactions",
  "credit_coupons",
  "exported_item_ownership",
];
const legacyTableRows = await sql.query(
  `SELECT table_name FROM information_schema.tables
   WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
  [legacyTables],
);
const presentLegacyTables = new Set(
  legacyTableRows.map((row) => row.table_name),
);
const missingLegacyTables = legacyTables.filter(
  (table) => !presentLegacyTables.has(table),
);

await sql.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
  filename TEXT PRIMARY KEY,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`);

const appliedRows = await sql.query(
  `SELECT filename, checksum FROM schema_migrations ORDER BY filename`,
);
const applied = new Map(appliedRows.map((row) => [row.filename, row.checksum]));

if (baselineThrough) {
  const cutoffIndex = files.findIndex((file) =>
    file.startsWith(baselineThrough),
  );
  if (cutoffIndex === -1) {
    throw new Error(
      `Refusing to baseline: no migration matches cutoff ${baselineThrough}.`,
    );
  }
  if (
    files.some(
      (file, index) => index > cutoffIndex && file.startsWith(baselineThrough),
    )
  ) {
    throw new Error(
      `Refusing to baseline: cutoff ${baselineThrough} matches more than one migration.`,
    );
  }
  const baselineFiles = files.slice(0, cutoffIndex + 1);
  const missingBaselineFiles = baselineFiles.filter(
    (file) => !applied.has(file),
  );
  if (missingBaselineFiles.length > 0 && missingLegacyTables.length > 0) {
    throw new Error(
      "Refusing to baseline: the database does not contain the expected legacy " +
        `schema (missing: ${missingLegacyTables.join(", ")}).`,
    );
  }

  console.log(
    `Legacy schema detected. Recording migrations through ${baselineThrough} without replaying SQL.`,
  );
  for (const file of baselineFiles) {
    const contents = readFileSync(path.join(migrationsDir, file));
    const fileChecksum = checksum(contents);
    const recordedChecksum = applied.get(file);

    if (recordedChecksum) {
      if (recordedChecksum !== fileChecksum) {
        throw new Error(
          `Migration ${file} was already applied with checksum ${recordedChecksum}, ` +
            `but the file now has checksum ${fileChecksum}. Applied migrations are immutable.`,
        );
      }
      console.log(`Baseline already records ${file}.`);
      continue;
    }

    await sql.query(
      `INSERT INTO schema_migrations (filename, checksum)
       VALUES ($1, $2)
       ON CONFLICT (filename) DO NOTHING`,
      [file, fileChecksum],
    );
    applied.set(file, fileChecksum);
    console.log(`Baselined ${file}.`);
  }
  console.log(
    `Migration baseline complete: ${baselineFiles.length} migration files recorded.`,
  );
}

function statementsFor(contents) {
  // The Neon HTTP driver accepts one statement per query. Keep this parser in
  // sync with the repository rule that migration files contain simple SQL
  // statements without dollar-quoted function bodies.
  return contents
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}

let appliedCount = 0;
let skippedCount = 0;

for (const file of files) {
  const contents = readFileSync(path.join(migrationsDir, file), "utf8");
  const fileChecksum = checksum(contents);
  const recordedChecksum = applied.get(file);

  if (recordedChecksum) {
    if (recordedChecksum !== fileChecksum) {
      throw new Error(
        `Migration ${file} was already applied with checksum ${recordedChecksum}, ` +
          `but the file now has checksum ${fileChecksum}. Applied migrations are immutable.`,
      );
    }

    console.log(`Skipping ${file} (already applied).`);
    skippedCount += 1;
    continue;
  }

  console.log(`Applying ${file}...`);
  const statements = statementsFor(contents);

  for (const statement of statements) {
    await sql.query(statement);
  }

  await sql.query(
    `INSERT INTO schema_migrations (filename, checksum)
     VALUES ($1, $2)
     ON CONFLICT (filename) DO NOTHING`,
    [file, fileChecksum],
  );

  console.log(`Applied ${file} (${statements.length} statements).`);
  appliedCount += 1;
}

console.log(
  `Migrations complete: ${appliedCount} applied, ${skippedCount} already present.`,
);
