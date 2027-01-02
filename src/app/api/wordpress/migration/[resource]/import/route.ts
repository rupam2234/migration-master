import { pool, requireUser } from "@/lib";

import { listShopifyLocations } from "@/lib/shopify-connector";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import {
  startCloudflareIngestionRun,
  getCloudflareIngestionConfig,
  createIngestionRunId,
} from "@/lib/cloudflare-ingestion";
import { getImportResource } from "@/lib/import-resources";
import { normalizeItemIds } from "@/lib/credit-ownership";
import { computeImportRequestHash } from "@/lib/import-intent";
import { NextRequest, NextResponse } from "next/server";

type ImportBody = {
  itemIds?: string[];
  /** Target blog, required only for posts. */
  blogId?: string;
};

// The route creates a durable import intent and starts ingestion asynchronously.
// It never waits for full source catalogue ingestion inside the request.
export const maxDuration = 60;

export async function POST(
  req: NextRequest,
  { params }: { params: { resource: string } },
) {
  const projectName = req.headers.get("x-projectName");
  const idempotencyKey = req.headers.get("idempotency-key")?.trim();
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

  const body = (await req.json().catch(() => null)) as ImportBody | null;
  const itemIds = normalizeItemIds(body?.itemIds ?? []);
  if (itemIds.length === 0)
    return NextResponse.json(
      { message: `Select at least one ${resource.label.toLowerCase()}` },
      { status: 400 },
    );
  if (itemIds.length > resource.maxPerImport)
    return NextResponse.json(
      {
        message: `Select no more than ${resource.maxPerImport} ${resource.labelPlural} per import request`,
      },
      { status: 400 },
    );

  // Articles must go somewhere specific. There is no safe default blog, so this
  // is refused rather than guessed.
  if (resource.requiresBlog && !String(body?.blogId ?? "").trim())
    return NextResponse.json(
      {
        message: `Choose a Shopify blog to import these ${resource.labelPlural} into`,
      },
      { status: 400 },
    );

  const source = await getWordPressSourceConnection({
    userId: user.id,
    projectName,
  });
  if (!source)
    return NextResponse.json(
      { message: "Connected WordPress source not found" },
      { status: 404 },
    );
  if (
    resource.source === "woo" &&
    (!source.wooConsumerKey || !source.wooConsumerSecret)
  )
    return NextResponse.json(
      { message: "Connected WooCommerce source not found" },
      { status: 404 },
    );

  const destinations = await pool.query(
    `SELECT id, destination_status, destination_credentials
       FROM migration_connections
      WHERE project_name = $1 AND user_id = $2
        AND source_platform = 'WordPress' AND destination_platform = 'Shopify'
      LIMIT 1`,
    [projectName, user.id],
  );
  const destination = destinations[0];
  const channelSecret = destination?.destination_credentials?.channelSecret;
  if (
    destination?.destination_status !== "CONNECTED" ||
    typeof channelSecret !== "string"
  ) {
    return NextResponse.json(
      { message: "Shopify import channel is not connected" },
      { status: 409 },
    );
  }

  // Only products carry stock, so only they need an active location. The UI
  // no longer asks the merchant to pick one: reuse the saved location if it is
  // still active, otherwise fall back to the first active one and persist it,
  // so the choice is made once and reused — not re-asked on every import.
  let locationId: string | null = null;
  if (resource.requiresLocation) {
    const credentials =
      destination?.destination_credentials &&
      typeof destination.destination_credentials === "object"
        ? (destination.destination_credentials as Record<string, unknown>)
        : {};
    const saved =
      typeof credentials.inventoryLocationId === "string"
        ? credentials.inventoryLocationId
        : null;
    const locations = await listShopifyLocations({
      connectionId: String(destination.id),
      channelSecret,
    });
    if (locations.length === 0) {
      return NextResponse.json(
        { message: "No active Shopify inventory location is available" },
        { status: 409 },
      );
    }
    const active =
      saved && locations.some((location) => location.id === saved)
        ? saved
        : locations[0].id;
    locationId = active;
    if (active !== saved) {
      await pool.query(
        `UPDATE migration_connections
            SET destination_credentials = $1, updated_at = NOW()
          WHERE id = $2`,
        [{ ...credentials, inventoryLocationId: active }, destination.id],
      );
    }
  }

  // A client idempotency key is required for durable import intent creation.
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return NextResponse.json(
      { message: "A valid Idempotency-Key header is required" },
      { status: 400 },
    );
  }

  let intentId: string;
  let runId: string;
  let status: string;
  let recovered = false;
  try {
    const intent = await createOrRetrieveImportIntent({
      userId: user.id,
      projectName,
      sourceConnectionId: source.id,
      destinationConnectionId: String(destination.id),
      resource: resource.key,
      selectedIds: itemIds,
      inventoryLocationId: locationId,
      blogId: body?.blogId ?? null,
      idempotencyKey,
    });

    intentId = intent.intentId;
    status = intent.status;
    recovered = intent.recovered;

    if (intent.isNew) {
      // Brand-new intent — persist a deterministic run identity and start it.
      runId = await initiateIngestionRun({
        intentId,
        userId: user.id,
        sourceConnectionId: source.id,
        resource: resource.key,
        idempotencyKey,
        siteUrl: source.siteUrl ?? "",
        sourceToken: source.token,
        wooConsumerKey: source.wooConsumerKey,
        wooConsumerSecret: source.wooConsumerSecret,
      });
    } else {
      // Existing intent — reuse its run identity if present.
      runId = intent.runId;
    }
  } catch (err) {
    if (err instanceof ImportIntentConflictError) {
      return NextResponse.json(
        {
          message:
            "Idempotency key already used for a different import request. Use a new key or repeat the original request.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        message:
          err instanceof Error ? err.message : "Unable to create import intent",
      },
      { status: 502 },
    );
  }

  return NextResponse.json(
    {
      intentId,
      runId,
      status,
      recovered,
      message: recovered
        ? "Existing import intent recovered"
        : "Import ingestion started",
    },
    { status: 202 },
  );
}

/**
 * Creates or retrieves an idempotent import intent, then persists a
 * deterministic ingestion run identity and starts the run without waiting.
 *
 * Returns { intentId, runId, status, recovered } where `recovered` is true when
 * an existing intent matched the idempotency key and request hash.
 */
async function createOrRetrieveImportIntent(input: {
  userId: string;
  projectName: string;
  sourceConnectionId: string;
  destinationConnectionId: string;
  resource: string;
  selectedIds: string[];
  inventoryLocationId: string | null;
  blogId: string | null;
  idempotencyKey: string;
}): Promise<{
  intentId: string;
  runId: string;
  status: string;
  recovered: boolean;
  isNew: boolean;
}> {
  const {
    userId,
    projectName,
    sourceConnectionId,
    destinationConnectionId,
    resource,
    selectedIds,
    inventoryLocationId,
    blogId,
    idempotencyKey,
  } = input;

  const requestHash = computeImportRequestHash({
    userId,
    projectId: projectName,
    sourceConnectionId,
    destinationConnectionId,
    resource,
    selectedIds,
    inventoryLocationId,
    blogId,
  });

  // Attempt to insert. The unique index on
  // (user_id, project_id, resource, client_idempotency_key) makes concurrent
  // duplicate requests collapse to a single winner — every loser gets zero rows
  // back from ON CONFLICT DO NOTHING and falls through to the lookup below.
  const inserted = await pool.query(
    `INSERT INTO import_intents
        (user_id, project_id, connection_id, destination_connection_id, resource,
         selected_ids, inventory_location_id, client_idempotency_key, request_hash, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING')
      ON CONFLICT (user_id, project_id, resource, client_idempotency_key)
      DO NOTHING
      RETURNING id, run_id, status, request_hash`,
    [
      userId,
      projectName,
      sourceConnectionId,
      destinationConnectionId,
      resource,
      JSON.stringify(selectedIds),
      inventoryLocationId,
      idempotencyKey,
      requestHash,
    ],
  );

  if (inserted.length > 0) {
    // We won the insert — this is a brand-new intent.
    const row = inserted[0];
    return {
      intentId: String(row.id),
      runId: String(row.run_id ?? ""),
      status: String(row.status),
      recovered: false,
      isNew: true,
    };
  }

  // Another request created the intent first (or it already existed). Look it up.
  const existing = await pool.query(
    `SELECT id, run_id, status, request_hash
       FROM import_intents
      WHERE user_id = $1 AND project_id = $2 AND resource = $3
        AND client_idempotency_key = $4
      LIMIT 1`,
    [userId, projectName, resource, idempotencyKey],
  );

  if (existing.length === 0) {
    // Should not happen — the conflict means a row exists — but stay safe.
    throw new Error("Import intent lookup failed after conflict");
  }

  const row = existing[0];
  // Same key, different request → 409.
  if (String(row.request_hash) !== requestHash) {
    throw new ImportIntentConflictError();
  }

  return {
    intentId: String(row.id),
    runId: String(row.run_id ?? ""),
    status: String(row.status),
    recovered: true,
    isNew: false,
  };
}

class ImportIntentConflictError extends Error {
  constructor() {
    super("Idempotency key already used for a different import request");
    this.name = "ImportIntentConflictError";
  }
}

/**
 * Persist a deterministic run identity on a newly-created intent and kick off
 * the ingestion run without waiting for completion.
 *
 * If the Worker start call times out or errors, the intent is left in place
 * with its runId so a retry reuses the same run identity — no duplicate
 * ingestion work is created.
 */
async function initiateIngestionRun(input: {
  intentId: string;
  userId: string;
  sourceConnectionId: string;
  resource: string;
  idempotencyKey: string;
  siteUrl: string;
  sourceToken: string | undefined;
  wooConsumerKey: string | undefined;
  wooConsumerSecret: string | undefined;
}): Promise<string> {
  const {
    intentId,
    userId,
    sourceConnectionId,
    resource,
    idempotencyKey,
    siteUrl,
    sourceToken,
    wooConsumerKey,
    wooConsumerSecret,
  } = input;

  const runId = createIngestionRunId({
    userId,
    projectId: sourceConnectionId,
    direction: "wp_to_shopify",
    resource,
    idempotencyKey,
  });

  // Persist the run identity on the intent first. A retry that arrives before
  // the Worker start completes will find this runId and reuse it.
  await pool.query(
    `UPDATE import_intents
        SET run_id = $1, status = 'INGESTING', updated_at = NOW()
      WHERE id = $2`,
    [runId, intentId],
  );

  // Start the run on the Worker. Do not wait for completion — this request
  // must return immediately. If the start call throws (timeout, network, etc.),
  // the intent keeps its runId so a retry can re-attempt the same run rather
  // than creating duplicate ingestion work.
  try {
    const sourceUrl = new URL(siteUrl ?? "");
    const ingestionConfig = getCloudflareIngestionConfig();
    await startCloudflareIngestionRun(ingestionConfig, {
      runId,
      userId,
      projectId: sourceConnectionId,
      direction: "wp_to_shopify",
      resource,
      sourceHost: sourceUrl.hostname.toLowerCase(),
      sourceUrl: sourceUrl.origin,
      sourceToken,
      wooConsumerKey,
      wooConsumerSecret,
      totalPages: 1,
    });
  } catch (startErr) {
    // The Worker start request timed out or failed. Do not mark the intent
    // FAILED — the run identity is durable and a retry can reuse it.
    console.error("Failed to start ingestion run", {
      runId,
      intentId,
      error: startErr instanceof Error ? startErr.message : String(startErr),
    });
  }

  return runId;
}
