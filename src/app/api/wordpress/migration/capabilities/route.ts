import { requireUser } from "@/lib";
import { detectCapabilities } from "@/lib/wp-capabilities";
import { NextRequest, NextResponse } from "next/server";

/**
 * Reports what the source site can do, so the setup checklist can be derived
 * from the site rather than only from what the merchant said.
 *
 * The merchant's WooCommerce answer is passed through as `wooCommerce`; when it
 * disagrees with the site, `mismatch` is true and the caller should show the
 * detected value instead. That keeps a wrong guess from silently leading to a
 * migration of store resources the site cannot supply.
 *
 * `reachable: false` with `wooCommerce: null` is a normal state before the
 * plugin is installed — the add-project screen calls this to show progress, not
 * to gate it.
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

  const claimed = req.nextUrl.searchParams.get("wooCommerce");

  const detected = await detectCapabilities({
    userId: user.id,
    projectName,
    claimedWooCommerce: claimed === null ? undefined : claimed === "true",
  });

  return NextResponse.json(detected, {
    headers: { "Cache-Control": "private, max-age=60" },
  });
}
