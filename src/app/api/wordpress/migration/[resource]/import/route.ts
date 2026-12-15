import { pool, requireUser } from "@/lib";
import {
  createShopifyImportJob,
  listShopifyLocations,
  type ShopifyImportJob,
} from "@/lib/shopify-connector";
import { getWordPressSourceConnection } from "@/lib/wordpress-connector";
import { checkSelectedRecords } from "@/lib/import-catalog";
import { getImportResource } from "@/lib/import-resources";
import { normalizeItemIds } from "@/lib/credit-ownership";
import { previewImportCredits } from "@/lib/import-credits";
import { sourcePathFor } from "@/lib/import-redirects";
import {
  parseReplacements,
  rewritePayloadHtml,
  type ContentReplacement,
} from "@/lib/migration-foundation";
import { NextRequest, NextResponse } from "next/server";

/**
 * Items posted per job. The connector accepts at most 25 per request, so this
 * must not exceed that; a smaller number would just mean more polls.
 */
const BATCH_SIZE = 25;

type ImportBody = {
  itemIds?: string[];
  /** Target blog, required only for posts. */
  blogId?: string;
};

// The route creates every batch up front and returns the queued jobs. Processing
// is then driven slice by slice from the browser, so this request never blocks
// until the whole selection has been written to Shopify.
export const maxDuration = 60;

export async function POST(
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

  try {
    // Reads the same cached catalogue the preflight check uses, and validates only
    // the selected ids. A cache miss walks the store once, not once per route.
    const checked = await checkSelectedRecords(source, resource.key, itemIds);
    const missing = itemIds.filter((id) => !checked.has(id));
    const invalid = itemIds.filter((id) => {
      const entry = checked.get(id);
      return entry && !entry.validation.valid;
    });
    if (missing.length || invalid.length) {
      return NextResponse.json(
        {
          message: `Selection contains missing or invalid ${resource.labelPlural}`,
          missing,
          invalid,
        },
        { status: 422 },
      );
    }
    const selected = itemIds.map((id) => checked.get(id)!);

    // Cost is measured before any work starts and the import is refused if the
    // balance cannot cover it, exactly as the export pipeline does. The user
    // deselects items or buys credits and retries; nothing is started and then
    // left half-finished. Records migrated before cost nothing, so re-importing
    // them never blocks an import.
    const credits = await previewImportCredits({
      userId: user.id,
      project: projectName,
      itemIds,
      resource: resource.key,
    });
    if (!credits.affordable)
      return NextResponse.json(
        {
          message: `Insufficient credits. Required: ${credits.billable}, Available: ${credits.balance}`,
          reason: "INSUFFICIENT_CREDITS",
          credits: {
            ...credits,
            shortfall: credits.billable - credits.balance,
          },
        },
        { status: 402 },
      );

    const blogId = String(body?.blogId ?? "").trim();
    // Content migrated from an earlier Shopify store carries that store's
    // absolute links, so the merchant's find/replace runs here — on the SaaS
    // side, where the setting lives — rather than in the connector.
    const replacements: ContentReplacement[] = parseReplacements(
      destination?.destination_credentials?.contentReplacements,
    );
    // Redirects are the merchant's choice, so the setting is read here, on the
    // SaaS side, and each authorised item carries the path it used to live at.
    // The connector turns that path into a Shopify redirect pointing at the
    // page it actually created, which only it knows.
    const createRedirects =
      resource.supportsRedirects &&
      destination?.destination_credentials?.createRedirects === true;
    const created = [];
    for (let index = 0; index < selected.length; index += BATCH_SIZE) {
      const batch = selected.slice(index, index + BATCH_SIZE);
      created.push(
        await createShopifyImportJob({
          connectionId: String(destination.id),
          channelSecret,
          resource: resource.key,
          items: batch.map((entry) => {
            const payload = rewritePayloadHtml(
              {
                ...entry.record.payload,
                // The inventory location is a Shopify-side setting, not a source
                // field, so it is attached here rather than normalised in.
                ...(locationId ? { inventoryLocationId: locationId } : {}),
                // Articles carry their destination blog the same way.
                ...(blogId ? { blogId } : {}),
              } as Record<string, unknown>,
              replacements,
            );
            if (createRedirects) {
              const from = sourcePathFor(
                entry.record.payload,
                source.siteUrl ?? "",
              );
              // The directive is added after the content replacements, so a
              // find/replace rule can never rewrite a URL path.
              if (from) payload.redirect = { from };
            }
            return { externalId: entry.record.sourceId, payload };
          }),
        }),
      );
    }

    // Processing is driven slice by slice from the browser, so this request
    // returns the queued jobs immediately. Kicking a tick here as well would
    // make the click block for the whole duration of a batch, which is what made
    // the status card sit still and then jump to its final state.
    const jobs: ShopifyImportJob[] = created.map((job) => job.job);

    return NextResponse.json(
      { jobs, submitted: selected.length, credits },
      { status: 202 },
    );
  } catch (err) {
    return NextResponse.json(
      {
        message:
          err instanceof Error
            ? err.message
            : `Unable to submit ${resource.labelPlural} import`,
      },
      { status: 502 },
    );
  }
}
