/**
 * Perform a read-only connectivity check against DATABASE_URL.
 *
 * The URL and its credentials are never printed. This script is intentionally
 * small so protected deployment workflows can verify a database credential
 * before copying it to another independently deployed service.
 */
import { neon } from "@neondatabase/serverless";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const sql = neon(databaseUrl);
const rows = await sql`SELECT 1 AS ok`;

if (rows.length !== 1 || Number(rows[0]?.ok) !== 1) {
  throw new Error("Database connectivity check failed");
}

console.log("Database connectivity verified");
