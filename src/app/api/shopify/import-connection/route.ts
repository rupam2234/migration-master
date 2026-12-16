import {
  getShopifyConnectorStatus,
  getShopifyConnectorUrl,
  pool,
  resolveShopifyConnectionReadiness,
  requireUser,
} from "@/lib";
import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const projectName = req.nextUrl.searchParams.get("project");

  if (!projectName) {
    return NextResponse.json(
      { message: "Missing project parameter" },
      { status: 400 },
    );
  }

  const { user, error } = await requireUser();
  if (error) return error;

  try {
    const result = await pool.query(
      `
        SELECT
          id,
          project_name,
          source_platform,
          source_address,
          source_status,
          destination_platform,
          destination_address,
          destination_status,
          destination_credentials,
          created_at,
          updated_at
        FROM migration_connections
        WHERE project_name = $1
          AND user_id = $2
          AND destination_platform = 'Shopify'
        LIMIT 1
      `,
      [projectName, user.id],
    );

    const project = result?.[0];

    if (!project) {
      return NextResponse.json(
        { message: "Project connection not found" },
        { status: 404 },
      );
    }

    let storedConnected = project.destination_status === "CONNECTED";

    // Diagnostics only (never a secret value): lets the dashboard tell
    // "waiting for merchant approval" apart from "channel not provisioned".
    const credentials =
      project.destination_credentials &&
      typeof project.destination_credentials === "object"
        ? (project.destination_credentials as Record<string, unknown>)
        : null;
    const channelProvisioned = Boolean(credentials?.channelSecret);

    const channelSecret =
      typeof credentials?.channelSecret === "string"
        ? credentials.channelSecret
        : null;

    let connectorStatus = null;
    if (storedConnected && channelSecret) {
      try {
        connectorStatus = await getShopifyConnectorStatus({
          connectionId: String(project.id),
          channelSecret,
        });
      } catch (error) {
        console.error("Failed to verify Shopify connector status:", error);
      }
    }

    // The persisted destination_status records that OAuth completed at some
    // point; it does not prove that the Shopify app is still installed. The
    // uninstall webhook removes the connector session but deliberately does
    // not mutate the SaaS-owned project row, so reconcile that stale flag
    // against the live connector session here.
    const readiness = resolveShopifyConnectionReadiness({
      storedStatus: project.destination_status,
      channelProvisioned,
      connectorStatus,
    });

    if (readiness.appMissing) {
      await pool.query(
        `
          UPDATE migration_connections
          SET destination_status = 'PENDING',
              updated_at = NOW()
          WHERE id = $1
            AND user_id = $2
            AND destination_status = 'CONNECTED'
        `,
        [project.id, user.id],
      );
      storedConnected = false;
    }

    const connected = readiness.connected;
    const verificationFailed = readiness.verificationFailed;

    // Values are embedded verbatim: the Shopify connector validates
    // shop === destination_address and connectionId === migration_connections.id
    // before starting OAuth.
    let connectUrl: string | null = null;

    if (
      !connected &&
      !verificationFailed &&
      channelProvisioned &&
      project.id &&
      project.destination_address
    ) {
      const url = new URL("/auth/start", getShopifyConnectorUrl());
      url.searchParams.set("shop", project.destination_address);
      url.searchParams.set("connectionId", project.id);
      // A project whose stored state was CONNECTED still needs the explicit
      // re-authorisation path after an uninstall, expiry, or temporary session
      // loss. The connector only accepts PENDING projects on a normal connect.
      if (storedConnected) url.searchParams.set("reauthorize", "1");
      connectUrl = url.toString();
    }

    // A store that authorised the app before a scope was added still holds the
    // old, narrower grant. Every write it is missing then fails with "Not
    // authorized" part way through an import, which the merchant cannot
    // diagnose or fix from the dashboard.
    //
    // Re-authorising is a fresh OAuth round trip, which the connector only
    // starts for an explicitly requested re-authorisation — a plain connect
    // link is refused for an already connected project.
    const missingScopes = connectorStatus?.missingScopes ?? null;
    const scopesKnown = connectorStatus?.scopesKnown === true;
    let reconnectUrl: string | null = null;
    let resyncUrl: string | null = null;

    // A connected destination can still be explicitly re-authorized from
    // project settings (for example after rotating credentials). The normal
    // connector entry point rejects an already-connected project unless the
    // explicit reauthorize flag is present.
    if (connected && project.id && project.destination_address) {
      const url = new URL("/auth/start", getShopifyConnectorUrl());
      url.searchParams.set("shop", project.destination_address);
      url.searchParams.set("connectionId", project.id);
      url.searchParams.set("reauthorize", "1");
      resyncUrl = url.toString();
    }

    if (
      connected &&
      project.id &&
      project.destination_address &&
      (missingScopes?.length ?? 0) > 0
    ) {
      const url = new URL("/auth/start", getShopifyConnectorUrl());
      url.searchParams.set("shop", project.destination_address);
      url.searchParams.set("connectionId", project.id);
      url.searchParams.set("reauthorize", "1");
      reconnectUrl = url.toString();
    }

    return NextResponse.json({
      id: project.id,
      projectName: project.project_name,
      shopDomain: project.destination_address,
      sourceAddress: project.source_address,
      sourceStatus: project.source_status,
      createdAt: project.created_at,
      updatedAt: project.updated_at,
      status: connected
        ? "CONNECTED"
        : readiness.verificationFailed
          ? "UNVERIFIED"
          : "PENDING",
      connected,
      /** Whether the live connector confirmed a usable Shopify app session. */
      appInstalled: readiness.appInstalled,
      reauthorizationRequired: readiness.reauthorizationRequired,
      verificationFailed,
      channelProvisioned,
      connectorUrl: getShopifyConnectorUrl(),
      connectorStatus,
      connectUrl,
      reconnectUrl,
      resyncUrl,
      missingScopes,
      scopesKnown,
      ...(connected
        ? { credentials: sanitizeCredentials(project.destination_credentials) }
        : {}),
    });
  } catch (error: any) {
    console.error("Error resolving Shopify import connection:", error);
    return NextResponse.json(
      { message: error?.message || "Internal server error" },
      { status: 500 },
    );
  }
}

// destination_credentials may hold secrets (e.g. channelSecret reserved for
// the Phase 1b HMAC middleware); never expose those to the browser.
function sanitizeCredentials(credentials: Record<string, unknown> | null) {
  if (!credentials || typeof credentials !== "object") return null;

  const safe: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(credentials)) {
    if (/secret|token|password|hmac/i.test(key)) continue;
    safe[key] = value;
  }

  return safe;
}
