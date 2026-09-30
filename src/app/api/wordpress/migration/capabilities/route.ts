import {
  fetchWordPressPluginPage,
  getWordPressSourceConnection,
} from "@/lib/wordpress-connector";
import { requireUser } from "@/lib";
import { unstable_cache } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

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

  const load = unstable_cache(
    () =>
      fetchWordPressPluginPage({
        connection,
        path: "capabilities",
      }),
    ["wp-capabilities", connection.id],
    { revalidate: 60 * 60, tags: [`wp-capabilities:${connection.id}`] },
  );

  try {
    return NextResponse.json(await load(), {
      headers: { "Cache-Control": "private, max-age=300" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to load capabilities",
      },
      { status: 502 },
    );
  }
}
