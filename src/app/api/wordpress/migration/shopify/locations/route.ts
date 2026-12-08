import { listShopifyLocations } from "@/lib/shopify-connector";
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
    return NextResponse.json({
      locations: await listShopifyLocations({
        connectionId: String(project.id),
        channelSecret: secret,
      }),
      selectedLocationId:
        typeof project.destination_credentials?.inventoryLocationId === "string"
          ? project.destination_credentials.inventoryLocationId
          : null,
    });
  } catch (err) {
    const rawMessage =
      err instanceof Error
        ? err.message
        : "Unable to load Shopify inventory locations";
    const message = /access denied|read_locations|scope/i.test(rawMessage)
      ? "Shopify has not granted access to inventory locations. Reconnect/reauthorize the Shopify app, then try again."
      : rawMessage;
    console.error("Shopify locations proxy error", { projectName, message });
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
    locationId?: string;
  } | null;
  const locationId = String(body?.locationId ?? "");
  if (!locationId.startsWith("gid://shopify/Location/"))
    return NextResponse.json(
      { message: "Invalid Shopify location ID" },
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
    const locations = await listShopifyLocations({
      connectionId: String(project.id),
      channelSecret: secret,
    });
    if (!locations.some((location) => location.id === locationId))
      return NextResponse.json(
        { message: "Location is not active" },
        { status: 422 },
      );
    const credentials = {
      ...(project.destination_credentials ?? {}),
      inventoryLocationId: locationId,
    };
    await pool.query(
      `UPDATE migration_connections SET destination_credentials = $1, updated_at = NOW() WHERE id = $2`,
      [credentials, project.id],
    );
    return NextResponse.json({ locationId });
  } catch (err) {
    return NextResponse.json(
      {
        message: err instanceof Error ? err.message : "Unable to save location",
      },
      { status: 502 },
    );
  }
}
