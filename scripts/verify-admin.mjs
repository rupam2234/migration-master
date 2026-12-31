import { neon } from "@neondatabase/serverless";
import { loadDatabaseEnv } from "./db-env.mjs";

loadDatabaseEnv();

const sql = neon(process.env.DATABASE_URL);

async function main() {
  // Check users table columns
  const cols = await sql`
    SELECT column_name FROM information_schema.columns 
    WHERE table_name = 'users' AND table_schema = 'public'
  `;
  console.log("Users table columns:");
  cols.forEach(c => console.log(`  ${c.column_name}`));

  // Check users data
  const users = await sql`SELECT id, email, role FROM users`;
  console.log("\nUsers in database:");
  users.forEach(u => console.log(`  ${u.email} | role: ${u.role} | id: ${u.id}`));

  // Check source_snapshots count
  const snapshots = await sql`SELECT COUNT(*)::int AS cnt FROM source_snapshots`;
  console.log(`\nsource_snapshots: ${snapshots[0].cnt} rows`);

  // Check payment_transactions count
  const payments = await sql`SELECT COUNT(*)::int AS cnt FROM payment_transactions`;
  console.log(`payment_transactions: ${payments[0].cnt} rows`);
}

main().catch(console.error);