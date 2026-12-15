import { listShopifyBlogs } from "@/lib/shopify-connector";
import { pool, requireUser } from "@/lib";
import { NextRequest, NextResponse } from "next/server";

async function getProject(userId: string, projectName: string) {
  const rows = await pool.query(
    `SELECT id, destination_status, destination_credentials
       FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, userId],
  );
  return rows[0] ?? null;
}

/**
 * The Shopify blogs this project can post into.
 *
 * Only posts need it — an article must belong to a blog and Shopify has no
 * default — so the panel requests it only for that resource. Requires
 * `read_content`, which the app already holds.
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

  const rows = await pool.query(
    `SELECT id, destination_status, destination_credentials FROM migration_connections WHERE project_name = $1 AND user_id = $2 AND source_platform = 'WordPress' AND destination_platform = 'Shopify' LIMIT 1`,
    [projectName, user.id],
  );
  const project = rows[0];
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
    const blogs = await listShopifyBlogs({
      connectionId: String(project.id),
      channelSecret: secret,
    });
    return NextResponse.json(
      { blogs },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (err) {
    const raw =
      err instanceof Error ? err.message : "Unable to load Shopify blogs";
    const message = /access denied|scope/i.test(raw)
      ? "Shopify has not granted access to blogs. Reconnect/reauthorize the Shopify app, then try again."
      : raw;
    console.error("Shopify blogs proxy error", { projectName, message });
    return NextResponse.json({ message }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const projectName = req.headers.get("x-projectName");
  const { user, error } = await requireUser();
  if (error) return error;
  if (!projectName)
    return NextResponse.json({ message: "projectName is required" }, { status: 400 });

  const body = (await req.json().catch(() => null)) as { blogId?: string } | null;
  const blogId = String(body?.blogId ?? "");
  if (!blogId.startsWith("gid://shopify/Blog/"))
    return NextResponse.json({ message: "Invalid Shopify blog ID" }, { status: 400 });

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
    const blogs = await listShopifyBlogs({
      connectionId: String(project.id),
      channelSecret: secret,
    });
    if (!blogs.some((blog) => blog.id === blogId))
      return NextResponse.json(
        { message: "Blog is not active" },
        { status: 422 },
      );
    const credentials = {
      ...(project.destination_credentials ?? {}),
      blogId,
    };
    await pool.query(
      `UPDATE migration_connections SET destination_credentials = $1, updated_at = NOW() WHERE id = $2`,
      [credentials, project.id],
    );
    return NextResponse.json({ blogId });
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : "Unable to save blog" },
      { status: 502 },
    );
  }
}
