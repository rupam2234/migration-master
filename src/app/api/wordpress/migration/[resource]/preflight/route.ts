import { pool, requireUser } from "@/lib";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import {
  invalidateImportCatalog,
  runResourcePreflight,
} from "@/lib/import-catalog";
import { previewImportCredits } from "@/lib/import-credits";
import { getImportResource } from "@/lib/import-resources";
import {
  listShopifyBlogs,
  listShopifyLocations,
} from "@/lib/shopify-connector";
import { NextRequest, NextResponse } from "next/server";

/**
 * Validates one resource's source records and returns the summary the direct
 * import panel renders.
 *
 * `?refresh=1` is an explicit user action, so the cached catalogue is dropped
 * first — otherwise a check can report results up to an hour old and the UI feels
 * frozen even though it completed.
 *
 * The response also carries a `shopify` readiness block for the WordPress →
 * Shopify direction: whether the destination channel is connected and whether
 * the resource has what it needs (an active inventory location for products, a
 * saved blog for posts). The panel uses it to show "ready to import" vs. the
 * exact reason it is not.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { resource: string } },
) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
    );

  const resource = getImportResource(params.resource);
  if (!resource)
    return NextResponse.json(
      { message: `Direct import does not support "${params.resource}"` },
      { status: 404 },
    );

  const connection = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!connection)
    return NextResponse.json(
      { message: "Connected WordPress source not found" },
      { status: 404 },
    );
  // WordPress content comes from the plugin, WooCommerce records from the
  // store's REST API. Asking for the wrong one reports a connection problem
  // that is really a misconfiguration, so it is named here.
  if (
    resource.source === "woo" &&
    (!connection.wooConsumerKey || !connection.wooConsumerSecret)
  )
    return NextResponse.json(
      { message: "WooCommerce is not connected for this project" },
      { status: 409 },
    );

  if (req.nextUrl.searchParams.get("refresh") === "1") {
    invalidateImportCatalog(connection, resource.key);
  }

  try {
    const summary = await runResourcePreflight(connection, resource.key);

    // Shopify-side readiness for the direct-import direction.
    const shopify = await getShopifyReadiness(user.id, projectName, resource);

    // Quote credits only for the merchant's selection when provided, otherwise
    // fall back to every valid record in the catalogue. This mirrors the CSV
    // export path, which checks ownership for the selected items specifically
    // rather than for the whole catalogue.
    const requestedIds = req.nextUrl.searchParams.get("itemIds");
    const validSourceIds = requestedIds
      ? requestedIds.split(",").filter(Boolean)
      : summary.records
          .filter((r) => r.valid)
          .map((r) => r.sourceId);
    const credits = await previewImportCredits({
      userId: user.id,
      project: projectName,
      itemIds: validSourceIds,
      resource: resource.key,
    });

    return NextResponse.json(
      { ...summary, shopify, credits },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : `Unable to check ${resource.labelPlural}`,
      },
      { status: 502 },
    );
  }
}

/**
 * Reports whether the Shopify destination can accept an import of this
 * resource right now: channel connected + provisioned, an active inventory
 * location available (products), and a blog saved (posts). Location/blog
 * counts are only fetched when the channel is connected, so a disconnected
 * project fails fast instead of timing out on connector calls.
 */
async function getShopifyReadiness(
  userId: string,
  projectName: string,
  resource: NonNullable<ReturnType<typeof getImportResource>>,
) {
  const rows = await pool.query(
    `SELECT id, destination_status, destination_credentials
       FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, userId],
  );
  const project = rows[0];
  const credentials =
    project?.destination_credentials &&
    typeof project.destination_credentials === "object"
      ? (project.destination_credentials as Record<string, unknown>)
      : {};
  const channelSecret =
    typeof credentials.channelSecret === "string"
      ? credentials.channelSecret
      : null;
  const connected = project?.destination_status === "CONNECTED";
  const channelProvisioned = Boolean(channelSecret);

  const reasons: string[] = [];
  if (!connected) reasons.push("Shopify import channel is not connected");
  if (connected && !channelProvisioned)
    reasons.push("Channel secret is not provisioned yet");

  let locations = 0;
  let blogs = 0;
  let savedLocationOk = false;
  let savedBlogOk = false;

  if (connected && channelSecret) {
    if (resource.requiresLocation) {
      const list = await listShopifyLocations({
        connectionId: String(project.id),
        channelSecret,
      });
      locations = list.length;
      const saved =
        typeof credentials.inventoryLocationId === "string"
          ? credentials.inventoryLocationId
          : null;
      savedLocationOk = Boolean(saved && list.some((l) => l.id === saved));
      if (locations === 0)
        reasons.push("No active Shopify inventory location is available");
    }
    if (resource.requiresBlog) {
      const list = await listShopifyBlogs({
        connectionId: String(project.id),
        channelSecret,
      });
      blogs = list.length;
      savedBlogOk =
        typeof credentials.blogId === "string" &&
        list.some((b) => b.id === credentials.blogId);
      if (!savedBlogOk)
        reasons.push("No Shopify blog is selected for posts yet");
    }
  }

  return {
    connected,
    channelProvisioned,
    ready: reasons.length === 0,
    reasons,
    locations,
    blogs,
    savedLocationOk,
    savedBlogOk,
  };
}
