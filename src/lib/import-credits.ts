import { creditScopeFor, getImportResource } from "./import-resources";
import {
  normalizeItemIds,
  quoteOwnedCredits,
  settleOwnedItemCredits,
  type ItemScope,
  type OwnedCreditsQuote,
  type SettledCredits,
} from "./credit-ownership";

/**
 * Credits for direct product imports into Shopify.
 *
 * There is no billing system here — only the two calls the shared ownership
 * module exposes, bound to this feature's scope. That matters for two reasons:
 *
 *  1. One price for the same items. A direct import runs WordPress → Shopify on
 *     the `products` resource, which is the exact scope the CSV export bills
 *     under. Ownership is keyed by (user, project, direction, resource, item),
 *     so products already paid for as a CSV export are free to import straight
 *     into Shopify, and vice versa. The user is never charged twice for one set
 *     of products, whichever way they ask for it.
 *  2. One set of rules. Both flows gate on a quote before starting and settle
 *     only what actually landed, through the same atomic statement.
 *
 * The two behaviours that differ from export are deliberate:
 *
 *  - Only items that actually landed are charged. An import can fail per
 *    product, so charging up front would bill for work that never happened.
 *  - Settling is therefore per job, once the job reaches a terminal state.
 */
/**
 * Item statuses that represent work that actually reached Shopify.
 *
 * SUCCEEDED — created from scratch. UPDATED — already present in Shopify and
 * completed/repaired, which is still real work. SKIPPED (unchanged) and FAILED
 * did nothing, so neither is billable.
 */
const BILLABLE_ITEM_STATUSES = new Set(["SUCCEEDED", "UPDATED"]);

export type ImportItemOutcome = { externalId: string; status: string };

export type { OwnedCreditsQuote as ImportCreditPreview };

/**
 * The namespace a resource bills under, resolved from the shared table.
 *
 * This is what makes "pay once" hold per resource rather than only for products:
 * the CSV export and the direct import of the same WordPress records resolve to
 * the same scope, so ownership recognises the second one as already paid.
 */
function scopeFor(resource: string): ItemScope {
  return { direction: "wp_to_shopify", resource: creditScopeFor(resource) };
}

/** What a selection would cost, used to warn before any work starts. */
export function previewImportCredits(input: {
  userId: string;
  project: string;
  itemIds: string[];
  resource: string;
}): Promise<OwnedCreditsQuote> {
  const scope = scopeFor(input.resource);
  return quoteOwnedCredits({
    userId: input.userId,
    project: input.project,
    direction: scope.direction,
    resource: scope.resource,
    itemIds: input.itemIds,
  });
}

/**
 * Charges for a finished import job.
 *
 * Safe to call repeatedly for the same job: the first call claims ownership of
 * the delivered items, and every later call claims nothing and charges nothing.
 */
export function settleImportCredits(input: {
  userId: string;
  project: string;
  jobId: string;
  resource: string;
  items: ImportItemOutcome[];
}): Promise<SettledCredits> {
  const delivered = input.items.filter((item) =>
    BILLABLE_ITEM_STATUSES.has(item.status),
  );
  const label =
    getImportResource(input.resource)?.labelPlural ?? `${input.resource}s`;
  return settleOwnedItemCredits({
    userId: input.userId,
    project: input.project,
    scope: scopeFor(input.resource),
    reference: input.jobId,
    ledgerType: "IMPORT",
    description: `Credit deduction for ${input.resource} import: ${delivered.length} ${label} delivered to Shopify`,
    deliveredItemIds: normalizeItemIds(
      delivered.map((item) => item.externalId),
    ),
    totalItems: input.items.length,
  });
}
