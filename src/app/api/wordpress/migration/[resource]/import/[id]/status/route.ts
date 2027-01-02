import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

export async function GET(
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

  const rows = await pool.query(
    `SELECT id, user_id, project_id, resource, run_id, status, error
       FROM import_intents
      WHERE id = $1
        AND user_id = $2
        AND project_id = $3
      LIMIT 1`,
    [params.id, user.id, projectName],
  );
  const intent = rows[0];
  if (!intent)
    return NextResponse.json(
      { message: "Import intent not found" },
      { status: 404 },
    );

  const status = String(intent.status);
  let batches:
    | Array<{
        batchIndex: number;
        batchKey: string;
        status: string;
        connectorJobId: string | null;
        itemCount: number;
        error: string | null;
      }>
    | undefined;

  if (status === "JOBS_CREATED" || status === "PARTIAL") {
    const batchRows = await pool.query(
      `SELECT batch_key, batch_index, status, connector_job_id, item_count, error
         FROM import_intent_batches
        WHERE intent_id = $1
        ORDER BY batch_index ASC`,
      [params.id],
    );
    batches = batchRows.map((row) => ({
      batchIndex: Number(row.batch_index),
      batchKey: String(row.batch_key),
      status: String(row.status),
      connectorJobId: row.connector_job_id
        ? String(row.connector_job_id)
        : null,
      itemCount: Number(row.item_count),
      error: row.error ? String(row.error) : null,
    }));
  }

  return NextResponse.json({
    intentId: String(intent.id),
    status,
    runId: String(intent.run_id ?? ""),
    error: intent.error ?? null,
    ...(batches ? { batches } : {}),
  });
}
