import {
  buildWordPressConnectorCredentials,
  generateWordPressConnectorToken,
  isWordPressToShopifyFlow,
  pool,
  requireUser,
  WXRConfig,
} from "@/lib";
import { generateChannelSecret } from "@/lib/channel-secret";
import { revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

/**
 * Reverse-flow credential stewarding. The SaaS is the SOLE writer of
 * migration_connections.destination_* state (see REVERSE_MIGRATION_PLAN.md,
 * Implementation Status §Step 1 shared-database design):
 *
 *  WHO mints the channel secret: this handler, running under an
 *      authenticated dashboard session — the only code path that inserts
 *      migration_connections rows.
 *  WHEN: at first insert of a destination_platform='Shopify' row; preserved
 *      untouched afterwards; lazily backfilled if a legacy row lacks one;
 *      regenerated only when a caller explicitly supplies its own
 *      destination_credentials.channelSecret (deliberate rotation).
 *
 * Rotation must stay explicit: silent rotation would invalidate in-flight
 * HMAC-signed /api/mm/v1 imports once Phase 1b verification ships.
 */

/** Never echo credential-ish fields back to the browser. */
const SENSITIVE_KEY_RE = /secret|token|password|hmac/i;

/**
 * Strips credentials from Prisma-style RETURNING rows so responses to the
 * dashboard never contain the channel secret nor the WordPress connector
 * token inside metadata.
 */
function sanitizeProjectRows(rows: unknown): unknown {
  if (!Array.isArray(rows)) return rows;

  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;

    const clone: Record<string, unknown> = {
      ...(row as Record<string, unknown>),
    };

    delete clone.source_credentials;
    delete clone.destination_credentials;

    if (clone.metadata && typeof clone.metadata === "object") {
      const meta = { ...(clone.metadata as Record<string, unknown>) };

      if (meta.connector && typeof meta.connector === "object") {
        const conn = { ...(meta.connector as Record<string, unknown>) };
        delete conn.token;
        meta.connector = conn;
      }

      clone.metadata = meta;
    }

    // Defense-in-depth: drop any other sensitive-looking keys.
    for (const key of Object.keys(clone)) {
      if (SENSITIVE_KEY_RE.test(key)) delete clone[key];
    }

    return clone;
  });
}

export interface WPSettingsProps {
  wp_settings: WXRConfig;
  shopify_domain: string | null;
}

export interface MigrationProjectProps {
  project_name: string;
  source_platform: string;
  destination_platform: string;
  source_address: string;
  destination_address: string;
  source_status?: string;
  destination_status?: string;
  source_credentials?: Record<string, unknown> | null;
  destination_credentials?: Record<string, unknown> | null;
  settings?: Record<string, unknown> | null;
  /**
   * Explicitly issue a fresh WordPress connector token and reset the source to
   * PENDING_CONNECTOR. Ordinary re-saves preserve the existing token/status so
   * they cannot unexpectedly invalidate an installed plugin.
   */
  restart_connector?: boolean;
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const origin =
    req.headers.get("origin") ?? process.env.NEXT_PUBLIC_APP_URL ?? "";

  const { user, error } = await requireUser();
  if (error) return error;

  if (!body?.project_name) {
    return NextResponse.json(
      { message: "project_name is required" },
      { status: 400 },
    );
  }

  return createMigrationProject(body as MigrationProjectProps, user.id, origin);
}

async function createMigrationProject(
  payload: MigrationProjectProps,
  userId: string,
  origin: string,
) {
  const {
    project_name,
    source_platform,
    destination_platform,
    source_address,
    destination_address,
    source_status = "PENDING",
    destination_status = "PENDING",
    source_credentials = null,
    destination_credentials = null,
    settings = null,
    restart_connector = false,
  } = payload;

  const missingFields = [
    ["project_name", project_name],
    ["source_platform", source_platform],
    ["destination_platform", destination_platform],
    ["source_address", source_address],
    ["destination_address", destination_address],
  ]
    .filter(([, value]) => !value?.trim())
    .map(([name]) => name);

  if (missingFields.length > 0) {
    return NextResponse.json(
      {
        message: `Missing required project field${missingFields.length === 1 ? "" : "s"}: ${missingFields.join(", ")}`,
        missingFields,
      },
      { status: 400 },
    );
  }

  const isWordPressSourceProject = isWordPressToShopifyFlow(
    source_platform,
    destination_platform,
  );

  let connectorToken: string | null = null;
  let connectorCredentials: Record<string, unknown> | null = source_credentials;
  let effectiveSourceStatus = source_status;

  try {
    const existingRows = await pool.query(
      `
        SELECT source_status, source_credentials,
               destination_status, destination_credentials
        FROM migration_connections
        WHERE user_id = $1 AND project_name = $2
        LIMIT 1
      `,
      [userId, project_name.trim()],
    );
    const existing = existingRows?.[0];

    if (isWordPressSourceProject) {
      const storedSourceCredentials =
        existing?.source_credentials &&
        typeof existing.source_credentials === "object"
          ? (existing.source_credentials as Record<string, unknown>)
          : {};
      const storedConnectorToken =
        typeof storedSourceCredentials.connectorToken === "string"
          ? storedSourceCredentials.connectorToken
          : null;

      if (restart_connector || !existing || !storedConnectorToken) {
        connectorToken = generateWordPressConnectorToken();
        connectorCredentials = {
          ...(source_credentials ?? {}),
          ...buildWordPressConnectorCredentials(connectorToken),
          connectorToken,
        };
        effectiveSourceStatus =
          source_status === "PENDING" ? "PENDING_CONNECTOR" : source_status;
      } else {
        // An ordinary re-save must not invalidate the token held by an
        // already-installed plugin. Keep the live source status and credentials.
        connectorToken = storedConnectorToken;
        connectorCredentials = {
          ...storedSourceCredentials,
          ...(source_credentials ?? {}),
        };
        effectiveSourceStatus = existing.source_status ?? source_status;
      }
    }

    // Reverse-channel credential stewarding (see header docs):
    // merge any caller-provided destination credentials over the stored
    // ones, minting a channelSecret when none exists yet.
    let outboundDestinationCredentials = destination_credentials;
    let effectiveDestinationStatus = destination_status;

    if (destination_platform?.trim().toLowerCase() === "shopify") {
      if (
        effectiveDestinationStatus === "PENDING" &&
        existing?.destination_status === "CONNECTED"
      ) {
        // Idempotent wizard re-save must never silently un-connect.
        effectiveDestinationStatus = "CONNECTED";
      }

      const storedCreds =
        existing?.destination_credentials &&
        typeof existing.destination_credentials === "object"
          ? (existing.destination_credentials as Record<string, unknown>)
          : {};

      const mergedCreds: Record<string, unknown> = {
        ...storedCreds,
        ...(destination_credentials ?? {}),
      };

      if (!mergedCreds.channelSecret) {
        mergedCreds.channelSecret = generateChannelSecret();
        console.log(
          `[wp-settings] minted channelSecret for ${project_name.trim()} (${existing ? "backfill" : "create"})`,
        );
      }

      outboundDestinationCredentials = mergedCreds;
    }

    const result = await pool.query(
      `
            INSERT INTO migration_connections (
                user_id,
                project_name,
                source_platform,
                destination_platform,
                source_address,
                destination_address,
                source_status,
                destination_status,
                source_credentials,
                destination_credentials,
                metadata
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (user_id, project_name)
            DO UPDATE SET
                source_platform = EXCLUDED.source_platform,
                destination_platform = EXCLUDED.destination_platform,
                source_address = EXCLUDED.source_address,
                destination_address = EXCLUDED.destination_address,
                source_status = EXCLUDED.source_status,
                destination_status = EXCLUDED.destination_status,
                -- Preserve stored credentials when the caller did not send
                -- replacements. Re-saving a project from the new-project
                -- wizard must never wipe destination_credentials.channelSecret
                -- (kills the reverse-flow connect guard) nor the WordPress
                -- connector token of an already-connected source.
                source_credentials = COALESCE(
                    EXCLUDED.source_credentials,
                    migration_connections.source_credentials
                ),
                destination_credentials = COALESCE(
                    EXCLUDED.destination_credentials,
                    migration_connections.destination_credentials
                ),
                metadata = EXCLUDED.metadata,
                updated_at = NOW()
            RETURNING *;
            `,
      [
        userId,
        project_name.trim(),
        source_platform.trim(),
        destination_platform.trim(),
        source_address.trim(),
        destination_address.trim(),
        effectiveSourceStatus,
        effectiveDestinationStatus,
        connectorCredentials,
        outboundDestinationCredentials,
        {
          project_name: project_name.trim(),
          source_platform: source_platform.trim(),
          destination_platform: destination_platform.trim(),
          source_address: source_address.trim(),
          destination_address: destination_address.trim(),
          source_status: effectiveSourceStatus,
          destination_status,
          connector: connectorToken
            ? {
                required: true,
                state: "PENDING_CONNECTOR",
                token: connectorToken,
              }
            : null,
          settings,
        },
      ],
    );

    revalidateTag("user-projects");

    return NextResponse.json(
      {
        insertMigrationProject: sanitizeProjectRows(result),
        connector: connectorToken
          ? {
              token: connectorToken,
              downloadUrl: origin
                ? `/api/wordpress/wordpress-connector/download?token=${encodeURIComponent(
                    connectorToken,
                  )}&appUrl=${encodeURIComponent(origin)}&projectName=${encodeURIComponent(
                    project_name.trim(),
                  )}`
                : "/wordpress-source-connector.zip",
              pluginName: "Migration Master Connector",
            }
          : null,
      },
      { status: 201 },
    );
  } catch (error: any) {
    // console.log(error);
    return NextResponse.json(
      { message: error?.message || "Failed to save migration project" },
      { status: 500 },
    );
  }
}
