import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

/**
 * The import settings the merchant controls on the SaaS side.
 *
 * Only the redirect preference lives here for now. It is deliberately kept apart
 * from the collections route, which holds the same setting: that route validates
 * the category mapping against the merchant's live Shopify collections, which
 * needs a Shopify call and a scope the merchant may not have granted — far too
 * much to ask of a checkbox.
 *
 * The setting is read by the import route when it builds the job, so it has to
 * be stored before an import starts.
 */
async function getProject(userId: string, projectName: string) {
  const rows = await pool.query(
    `SELECT id, destination_credentials FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, userId],
  );
  return rows[0] ?? null;
}

export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const project = await getProject(user.id, projectName);
  if (!project)
    return NextResponse.json(
      { message: "Project connection not found" },
      { status: 404 },
    );

  return NextResponse.json({
    createRedirects:
      typeof project.destination_credentials?.createRedirects === "boolean"
        ? project.destination_credentials.createRedirects
        : false,
  });
}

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
    createRedirects?: boolean;
  } | null;
  const createRedirects = body?.createRedirects === true;

  try {
    const project = await getProject(user.id, projectName);
    if (!project)
      return NextResponse.json(
        { message: "Project connection not found" },
        { status: 404 },
      );

    // The other settings on the connection are kept: the credentials hold the
    // channel secret and the saved blog and collection mapping.
    const credentials = {
      ...(project.destination_credentials ?? {}),
      createRedirects,
    };
    await pool.query(
      `UPDATE migration_connections SET destination_credentials = $1, updated_at = NOW() WHERE id = $2`,
      [credentials, project.id],
    );
    return NextResponse.json({ createRedirects });
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to save import settings",
      },
      { status: 502 },
    );
  }
}
