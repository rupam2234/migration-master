import { requireUser } from "@/lib";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import {
  invalidateImportCatalog,
  runResourcePreflight,
} from "@/lib/import-catalog";
import { getImportResource } from "@/lib/import-resources";
import { NextRequest, NextResponse } from "next/server";

/**
 * Validates one resource's source records and returns the summary the direct
 * import panel renders.
 *
 * `?refresh=1` is an explicit user action, so the cached catalogue is dropped
 * first — otherwise a check can report results up to an hour old and the UI feels
 * frozen even though it completed.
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
    return NextResponse.json(
      await runResourcePreflight(connection, resource.key),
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
