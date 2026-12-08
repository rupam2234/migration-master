import { pool, requireUser } from "@/lib";
import { parseReplacements } from "@/lib/migration-foundation";
import { NextRequest, NextResponse } from "next/server";

async function getCredentials(userId: string, projectName: string) {
  const rows = await pool.query(
    `SELECT destination_credentials
       FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, userId],
  );
  const stored = rows[0]?.destination_credentials;
  return stored && typeof stored === "object"
    ? (stored as Record<string, unknown>)
    : {};
}

/** The configured link replacements, so the panel can render what is saved. */
export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );
  const credentials = await getCredentials(user.id, projectName);
  return NextResponse.json({
    replacements: parseReplacements(credentials.contentReplacements),
  });
}

/**
 * Stores the link replacements alongside the other destination settings.
 *
 * Merged key-wise so this never disturbs `channelSecret` or the saved inventory
 * location, which the connect guard and the products import both depend on.
 */
export async function POST(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const body = (await req.json().catch(() => null)) as {
    replacements?: unknown;
  } | null;
  // Normalising here means the rewriter only ever sees well-formed hosts.
  const replacements = parseReplacements(body?.replacements);
  const stored = await getCredentials(user.id, projectName);

  await pool.query(
    `UPDATE migration_connections
        SET destination_credentials = destination_credentials || $3::jsonb,
            updated_at = NOW()
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'`,
    [
      projectName,
      user.id,
      JSON.stringify({ contentReplacements: replacements }),
    ],
  );

  return NextResponse.json({
    replacements,
    saved: Boolean(stored || replacements.length),
  });
}
