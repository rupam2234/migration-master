import { requireUser } from "@/lib";
import {
  cancelCloudflareIngestionRun,
  createIngestionRunId,
  getCloudflareIngestionConfig,
  getCloudflareIngestionRun,
  getIngestionDatabase,
  startCloudflareIngestionRun,
} from "@/lib/cloudflare-ingestion";
import {
  fetchWordPressPluginPage,
  fetchWooCommercePage,
  getWordPressSourceConnection,
} from "@/lib";
import { NextRequest, NextResponse } from "next/server";

const WOOCOMMERCE_RESOURCES = new Set([
  "products",
  "customers",
  "coupons",
  "orders",
]);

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

  let body: { direction?: string; resource?: string };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
  }

  const direction = body.direction;
  const resource = body.resource;
  if (
    !direction ||
    (direction !== "wp_to_shopify" && direction !== "shopify_to_wp")
  ) {
    return NextResponse.json(
      { message: "direction must be 'wp_to_shopify' or 'shopify_to_wp'" },
      { status: 400 },
    );
  }
  if (!resource) {
    return NextResponse.json(
      { message: "resource is required" },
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
    const isWooCommerce = WOOCOMMERCE_RESOURCES.has(resource);
    let totalPages: number;
    let sourceToken: string | undefined;
    let wooConsumerKey: string | undefined;
    let wooConsumerSecret: string | undefined;

    if (isWooCommerce) {
      if (
        !connection.wooConsumerKey ||
        !connection.wooConsumerSecret
      ) {
        return NextResponse.json(
          { message: "WooCommerce API credentials are not configured" },
          { status: 400 },
        );
      }
      const firstPage = await fetchWooCommercePage<Record<string, unknown>>({
        connection,
        resource: resource as "products" | "orders" | "customers" | "coupons",
        page: 1,
        perPage: 50,
      });
      totalPages = Math.max(
        1,
        firstPage.totalPages,
      );
      wooConsumerKey = connection.wooConsumerKey;
      wooConsumerSecret = connection.wooConsumerSecret;
    } else {
      const firstPage = await fetchWordPressPluginPage<Record<string, unknown>>({
        connection,
        path: resource as
          | "capabilities"
          | "url-inventory"
          | "posts"
          | "pages"
          | "media"
          | "terms",
        params: { page: 1, per_page: 50 },
      });
      const pagination =
        firstPage && "pagination" in firstPage
          ? (firstPage.pagination as { total_pages?: number })
          : undefined;
      totalPages = Math.max(1, Number(pagination?.total_pages) || 1);
      sourceToken = connection.token;
    }

    const sourceUrl = new URL(connection.siteUrl ?? "");
    const runId = createIngestionRunId({
      userId: user.id,
      projectId: connection.id,
      direction: direction as "wp_to_shopify" | "shopify_to_wp",
      resource,
      idempotencyKey,
    });
    const result = await startCloudflareIngestionRun(
      getCloudflareIngestionConfig(),
      {
        runId,
        userId: user.id,
        projectId: connection.id,
        direction: direction as "wp_to_shopify" | "shopify_to_wp",
        resource,
        sourceHost: sourceUrl.hostname.toLowerCase(),
        sourceUrl: sourceUrl.origin,
        sourceToken,
        wooConsumerKey,
        wooConsumerSecret,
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
  const direction = req.nextUrl.searchParams.get("direction")?.trim();
  const resource = req.nextUrl.searchParams.get("resource")?.trim();
  if (!direction || !resource) {
    return NextResponse.json(
      { message: "direction and resource query params are required" },
      { status: 400 },
    );
  }
  if (
    !connection ||
    !(await ownsRun(user.id, connection.id, runId, direction, resource))
  ) {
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
  const direction = req.nextUrl.searchParams.get("direction")?.trim();
  const resource = req.nextUrl.searchParams.get("resource")?.trim();
  if (!direction || !resource) {
    return NextResponse.json(
      { message: "direction and resource query params are required" },
      { status: 400 },
    );
  }
  if (
    !connection ||
    !(await ownsRun(user.id, connection.id, runId, direction, resource))
  ) {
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
  direction: string,
  resource: string,
): Promise<boolean> {
  const rows = await getIngestionDatabase().query(
    `SELECT 1
       FROM ingestion_runs
      WHERE id = $1::uuid
        AND user_id = $2::uuid
        AND project_id = $3
        AND direction = $4
        AND resource = $5
      LIMIT 1`,
    [runId, userId, projectId, direction, resource],
  );
  return rows.length > 0;
}
