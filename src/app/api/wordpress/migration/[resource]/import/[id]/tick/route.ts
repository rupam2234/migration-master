import {
  ShopifyConnectorRequestError,
  startShopifyImportJob,
} from "@/lib/shopify-connector";
import { settleImportCredits } from "@/lib/import-credits";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

/**
 * One bounded slice of an import job, not the whole thing: the connector writes
 * several records per call so the request stays inside the platform timeout even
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
    // only for records that actually reached Shopify. The resource comes from
    // the job rather than the URL, so a settlement can never be billed against
    // the wrong namespace. Settlement is idempotent, so a repeated terminal tick
    // charges nothing extra.
    if (!RUNNING_STATES.has(job.status) && Array.isArray(job.items)) {
      try {
        const settlement = await settleImportCredits({
          userId: user.id,
          project: projectName,
          jobId: job.id,
          resource: job.resource,
          items: job.items.map((item) => ({
            externalId: String(item.externalId),
            status: String(item.status),
          })),
        });
        return NextResponse.json({ job, credits: settlement });
      } catch (settleError) {
        // The import itself succeeded; a billing failure must not be reported as
        // an import failure, so it is logged and the job is still returned.
        console.error("Failed to settle import credits", {
          jobId: job.id,
          project: projectName,
          error:
            settleError instanceof Error
              ? settleError.message
              : String(settleError),
        });
      }
    }

    return NextResponse.json({ job });
  } catch (err) {
    if (err instanceof ShopifyConnectorRequestError && err.status === 503) {
      return NextResponse.json(
        { message: err.message },
        { status: 503, headers: { "Retry-After": "1" } },
      );
    }
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to continue the import",
      },
      { status: 502 },
    );
  }
}
