import { startShopifyImportJob } from "@/lib/shopify-connector";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

// One bounded slice of an import job, not the whole thing: the connector writes
// a couple of products per call so every request stays inside the platform
// timeout even when images have to be verified and retried.
export const maxDuration = 60;

export async function POST(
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
    const { job } = await startShopifyImportJob({
      connectionId: String(project.id),
      channelSecret: secret,
      jobId: params.id,
    });
    return NextResponse.json({ job });
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : "Unable to continue the product import",
      },
      { status: 502 },
    );
  }
}
