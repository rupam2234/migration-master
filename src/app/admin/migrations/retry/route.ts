import { NextRequest, NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL!);

/**
 * Retry a failed migration by resetting its status to PENDING.
 * The ingestion worker will pick it up and process it again.
 */
export async function POST(req: NextRequest) {
  const formData = await req.formData();
  const migrationId = formData.get("migrationId") as string;
  const redirect = (formData.get("redirect") as string) || "/admin/migrations";

  if (!migrationId) {
    return NextResponse.redirect(
      new URL("/admin/migrations?error=missing_id", req.url),
    );
  }

  try {
    // Only allow retry of FAILED migrations
    await sql`
      UPDATE source_snapshots
      SET status = 'READY', error = NULL, updated_at = NOW()
      WHERE id = ${migrationId} AND status = 'FAILED'
    `;
  } catch (err) {
    console.error("Failed to retry migration:", err);
    return NextResponse.redirect(
      new URL("/admin/migrations?error=db_error", req.url),
    );
  }

  return NextResponse.redirect(new URL(redirect, req.url));
}
