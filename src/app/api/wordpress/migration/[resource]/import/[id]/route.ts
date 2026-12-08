import { getShopifyImportJob } from "@/lib/shopify-connector";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

/**
 * Reads a job's current status without advancing it.
 *
 * The browser drives progress through the tick route; this exists so a client
 * that reloaded mid-import can re-attach to a running job instead of showing a
 * reset card.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );
  const rows = await pool.query(
    `SELECT id, destination_status, destination_credentials FROM migration_connections WHERE project_name = $1 AND user_id = $2 AND source_platform = 'WordPress' AND destination_platform = 'Shopify' LIMIT 1`,
    [projectName, user.id],
  );
  const project = rows[0];
  const secret = project?.destination_credentials?.channelSecret;
  if (
    !project ||
    project.destination_status !== "CONNECTED" ||
    typeof secret !== "string"
  )
    return NextResponse.json(
      { message: "Shopify import channel is not connected" },
      { status: 409 },
    );
  try {
    return NextResponse.json(
      await getShopifyImportJob({
        connectionId: String(project.id),
        channelSecret: secret,
        jobId: params.id,
      }),
    );
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to load import status",
      },
      { status: 502 },
    );
  }
}
