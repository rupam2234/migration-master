import { startShopifyImportJob } from "@/lib/shopify-connector";
import { settleImportCredits } from "@/lib/import-credits";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

/**
 * One bounded slice of an import job, not the whole thing: the connector writes
 * several products per call so the request stays inside the platform timeout even
 * when images have to be uploaded and verified.
 */
export const maxDuration = 60;

const RUNNING_STATES = new Set(["QUEUED", "RUNNING"]);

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

    // Credits are settled once the job can no longer deliver anything new, and
    // only for products that actually reached Shopify. Settlement runs under the
    // same `wp_to_shopify` / `products` scope the CSV export bills against, and
    // it is idempotent, so a repeated terminal tick charges nothing extra.
    if (!RUNNING_STATES.has(job.status) && Array.isArray(job.items)) {
      try {
        const settlement = await settleImportCredits({
          userId: user.id,
          project: projectName,
          jobId: job.id,
          items: job.items.map((item) => ({
            externalId: String(item.externalId),
            status: String(item.status),
          })),
        });
        return NextResponse.json({ job, credits: settlement });
      } catch (error) {
        // The import itself succeeded; a billing failure must not be reported as
        // an import failure, so it is logged and the job is still returned.
        console.error("Failed to settle import credits", {
          jobId: job.id,
          project: projectName,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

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
