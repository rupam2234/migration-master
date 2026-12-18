import { requireUser } from "@/lib";
import {
  cancelCloudflareIngestionRun,
  createIngestionRunId,
  getCloudflareIngestionConfig,
  getCloudflareIngestionRun,
  getIngestionDatabase,
  startCloudflareIngestionRun,
} from "@/lib/cloudflare-ingestion";
import { fetchWordPressPluginPage, getWordPressSourceConnection } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const projectName = req.headers.get("x-projectName")?.trim();
  const idempotencyKey = req.headers.get("idempotency-key")?.trim();
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName) {
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );
  }
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return NextResponse.json(
      { message: "A valid Idempotency-Key header is required" },
      { status: 400 },
    );
  }

  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection) {
    return NextResponse.json(
      { message: "Connected WordPress source not found" },
      { status: 404 },
    );
  }

  try {
    const firstPage = await fetchWordPressPluginPage<Record<string, unknown>>({
      connection,
      path: "posts",
      params: { page: 1, per_page: 50 },
    });
    const pagination =
      firstPage && "pagination" in firstPage
        ? (firstPage.pagination as { total_pages?: number })
        : undefined;
    const totalPages = Math.max(1, Number(pagination?.total_pages) || 1);
    const sourceUrl = new URL(connection.siteUrl ?? "");
    const runId = createIngestionRunId({
      userId: user.id,
      projectId: connection.id,
      direction: "wp_to_shopify",
      resource: "posts",
      idempotencyKey,
    });
    const result = await startCloudflareIngestionRun(
      getCloudflareIngestionConfig(),
      {
        runId,
        userId: user.id,
        projectId: connection.id,
        direction: "wp_to_shopify",
        resource: "posts",
        sourceHost: sourceUrl.hostname.toLowerCase(),
        sourceUrl: sourceUrl.origin,
        sourceToken: connection.token,
        totalPages,
      },
    );
    return NextResponse.json(result, { status: 202 });
  } catch (cause) {
    const status =
      typeof cause === "object" && cause && "status" in cause
        ? Number(cause.status)
        : 502;
    const safeStatus = status >= 400 && status < 600 ? status : 502;
    return NextResponse.json(
      {
        message:
          cause instanceof Error
            ? cause.message
            : "Could not start source ingestion",
      },
      { status: safeStatus },
    );
  }
}

export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName")?.trim();
  const runId = req.nextUrl.searchParams.get("runId")?.trim();
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName || !runId) {
    return NextResponse.json(
      { message: "projectName and runId are required" },
      { status: 400 },
    );
  }
  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection || !(await ownsRun(user.id, connection.id, runId))) {
    return NextResponse.json({ message: "Run not found" }, { status: 404 });
  }
  try {
    return NextResponse.json(
      await getCloudflareIngestionRun(getCloudflareIngestionConfig(), runId),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { message: "Could not read ingestion status" },
      { status: 502 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const projectName = req.headers.get("x-projectName")?.trim();
  const runId = req.nextUrl.searchParams.get("runId")?.trim();
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName || !runId) {
    return NextResponse.json(
      { message: "projectName and runId are required" },
      { status: 400 },
    );
  }
  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection || !(await ownsRun(user.id, connection.id, runId))) {
    return NextResponse.json({ message: "Run not found" }, { status: 404 });
  }
  try {
    return NextResponse.json(
      await cancelCloudflareIngestionRun(getCloudflareIngestionConfig(), runId),
    );
  } catch {
    return NextResponse.json(
      { message: "Could not cancel ingestion run" },
      { status: 502 },
    );
  }
}

async function ownsRun(
  userId: string,
  projectId: string,
  runId: string,
): Promise<boolean> {
  const rows = await getIngestionDatabase().query(
    `SELECT 1
       FROM ingestion_runs
      WHERE id = $1::uuid
        AND user_id = $2::uuid
        AND project_id = $3
        AND direction = 'wp_to_shopify'
        AND resource = 'posts'
      LIMIT 1`,
    [runId, userId, projectId],
  );
  return rows.length > 0;
}
