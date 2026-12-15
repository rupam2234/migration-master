import { listShopifyCollections } from "@/lib/shopify-connector";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

async function getProject(userId: string, projectName: string) {
  const rows = await pool.query(
    `SELECT id, destination_status, destination_credentials FROM migration_connections WHERE project_name = $1 AND user_id = $2 AND source_platform = 'WordPress' AND destination_platform = 'Shopify' LIMIT 1`,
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
    const collections = await listShopifyCollections({
      connectionId: String(project.id),
      channelSecret: secret,
    });
    return NextResponse.json({
      collections,
      selectedCollectionMapping:
        typeof project.destination_credentials?.categoryMapping === "object"
          ? project.destination_credentials.categoryMapping
          : null,
      createRedirects:
        typeof project.destination_credentials?.createRedirects === "boolean"
          ? project.destination_credentials.createRedirects
          : false,
    });
  } catch (err) {
    const rawMessage =
      err instanceof Error ? err.message : "Unable to load Shopify collections";
    const message = /access denied|read_content|scope/i.test(rawMessage)
      ? "Shopify has not granted access to collections. Reconnect/reauthorize the Shopify app, then try again."
      : rawMessage;
    console.error("Shopify collections proxy error", { projectName, message });
    return NextResponse.json({ message }, { status: 502 });
  }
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
    categoryMapping?: Record<string, string>;
    createRedirects?: boolean;
  } | null;
  const categoryMapping = body?.categoryMapping ?? {};
  for (const collectionId of Object.values(categoryMapping)) {
    if (typeof collectionId !== "string" || !collectionId.startsWith("gid://shopify/Collection/")) {
      return NextResponse.json(
        { message: "Invalid Shopify collection ID in mapping" },
        { status: 400 },
      );
    }
  }
  const project = await getProject(user.id, projectName);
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
    const collections = await listShopifyCollections({
      connectionId: String(project.id),
      channelSecret: secret,
    });
    const collectionIds = new Set(collections.map((c) => c.id));
    for (const collectionId of Object.values(categoryMapping)) {
      if (!collectionIds.has(collectionId)) {
        return NextResponse.json(
          { message: "Collection is not active" },
          { status: 422 },
        );
      }
    }
    const credentials = {
      ...(project.destination_credentials ?? {}),
      categoryMapping,
    };
    // The redirect preference is not this route's business: it is stored with
    // the other import settings. Writing it here would reset the merchant's
    // choice every time a category mapping was saved, because this request
    // never carries the current value.
    await pool.query(
      `UPDATE migration_connections SET destination_credentials = $1, updated_at = NOW() WHERE id = $2`,
      [credentials, project.id],
    );
    return NextResponse.json({ categoryMapping });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Unable to save settings" },
      { status: 502 },
    );
  }
}
