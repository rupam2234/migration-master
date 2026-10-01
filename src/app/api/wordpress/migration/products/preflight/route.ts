import { requireUser } from "@/lib";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import {
  invalidateProductCatalog,
  runProductPreflight,
} from "@/lib/wp-product-catalog";
import { NextRequest, NextResponse } from "next/server";

/**
 * Validates the WooCommerce catalog and returns the summary the direct-import
 * panel renders. The crawl and the validation both live in
 * `wp-product-catalog`, which the import route reads too, so the two can never
 * disagree and a cache miss only walks the store once.
 *
 * `?refresh=1` is an explicit user action, so the cached catalog is dropped
 * first - otherwise a check can report results up to an hour old and the UI
 * feels frozen even though it completed.
 */
export async function GET(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json(
      { message: "projectName is required" },
      { status: 400 },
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
  if (!connection.wooConsumerKey || !connection.wooConsumerSecret)
    return NextResponse.json(
      { message: "WooCommerce is not connected for this project" },
      { status: 409 },
    );

  if (req.nextUrl.searchParams.get("refresh") === "1") {
    invalidateProductCatalog(connection);
  }

  try {
    return NextResponse.json(await runProductPreflight(connection), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : "Unable to run product preflight",
      },
      { status: 502 },
    );
  }
}
