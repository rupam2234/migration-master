import { requireUser } from "@/lib";
import pool from "@/lib/db";
import { finalizeImportIntent } from "@/lib/import-finalize";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 300;

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string; resource: string } },
) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const intentId = params.id;
  const resourceKey = params.resource;

  let body: { confirmed?: boolean };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
  }

  if (body.confirmed !== true) {
    return NextResponse.json(
      { message: "Finalization requires confirmed: true in the request body" },
      { status: 400 },
    );
  }

  const intentRows = await pool.query(
    `SELECT id, user_id, project_id, connection_id, destination_connection_id,
            resource, run_id, selected_ids, status
       FROM import_intents
      WHERE id = $1
        AND user_id = $2
        AND project_id = $3
      LIMIT 1`,
    [intentId, user.id, projectName],
  );

  const intent = intentRows[0];
  if (!intent) {
    return NextResponse.json(
      { message: "Import intent not found" },
      { status: 404 },
    );
  }

  const currentStatus = String(intent.status);
  if (currentStatus === "JOBS_CREATED") {
    return NextResponse.json(
      {
        message: "Import intent already finalized",
        intentId,
        status: currentStatus,
      },
      { status: 409 },
    );
  }
  if (currentStatus === "FAILED") {
    return NextResponse.json(
      { message: "Import intent has failed", intentId, status: currentStatus },
      { status: 409 },
    );
  }

  const destRows = await pool.query(
    `SELECT id, destination_status, destination_credentials
       FROM migration_connections
      WHERE id = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [String(intent.destination_connection_id), user.id],
  );
  const destination = destRows[0];
  const channelSecret = destination?.destination_credentials?.channelSecret;
  if (
    destination?.destination_status !== "CONNECTED" ||
    typeof channelSecret !== "string"
  ) {
    return NextResponse.json(
      { message: "Shopify import channel is not connected" },
      { status: 409 },
    );
  }

  const selectedIds = Array.isArray(intent.selected_ids)
    ? intent.selected_ids
    : [];

  try {
    const result = await finalizeImportIntent({
      intentId,
      userId: user.id,
      project: projectName,
      runId: String(intent.run_id),
      resourceKey,
      selectedIds,
      connectionId: String(intent.connection_id),
      channelSecret,
    });

    return NextResponse.json({
      intentId: result.intentId,
      status: result.status,
      batches: result.batches,
      skippedItems: result.skippedItems,
      message:
        result.status === "JOBS_CREATED"
          ? "Import finalized — connector jobs created"
          : "Import finalized partially — some batches failed",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Finalization failed";
    const status =
      message.includes("not completed") || message.includes("Unable to read")
        ? 409
        : message.includes("lease")
          ? 409
          : message.includes("credits")
            ? 402
            : 502;

    return NextResponse.json(
      { message, intentId, status: currentStatus },
      { status },
    );
  }
}
