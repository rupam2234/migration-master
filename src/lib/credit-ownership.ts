import pool from "./db";
import { getUserCreditBalance } from "./payment-utils";

/**
 * The single source of truth for "which source items has this user already been
 * billed for, and how do we charge for more".
 *
 * Every deliverable — a CSV export, a WXR export, a direct write into Shopify —
 * goes through these primitives, so they can never drift apart:
 *
 *  - `exported_item_ownership` records which source items a user has already
 *    migrated for a project. It is keyed by (user, project, direction, resource,
 *    item), which is what makes a repeat migration of the same items free.
 *  - `quoteOwnedCredits` prices a selection before any work starts, so the user
 *    is never quoted a price the settlement will not honour.
 *  - `settleOwnedItemCredits` claims ownership and debits the balance in one
 *    atomic statement, writing the ledger row with the deduction.
 *
 * Because ownership is namespaced only by (direction, resource), the same set of
 * products costs the same whether it is exported to CSV or written straight into
 * Shopify: paying once covers both.
 *
 * Neon HTTP queries are sessionless, so standalone BEGIN/COMMIT calls are not
 * atomic. Every mutation below is therefore a single statement rather than a
 * read-then-write pair.
 */

/** The direction + resource pair that owns a billed item. */
export type ItemScope = {
  direction: "shopify_to_wp" | "wp_to_shopify";
  resource: string;
};

/**
 * The ownership rows already held for these items. Queried in chunks so a large
 * selection stays inside Postgres' parameter limit.
 */
export async function getOwnedItemIds(
  input: { userId: string; project: string } & ItemScope & {
      itemIds: string[];
    },
): Promise<Set<string>> {
  const itemIds = normalizeItemIds(input.itemIds);
  if (itemIds.length === 0) return new Set();

  const owned = new Set<string>();
  const chunkSize = 1_000;
  for (let start = 0; start < itemIds.length; start += chunkSize) {
    const rows = await pool.query(
      `SELECT item_id FROM exported_item_ownership
       WHERE user_id = $1 AND project = $2 AND direction = $3 AND resource = $4
         AND item_id = ANY($5::text[])`,
      [
        input.userId,
        input.project,
        input.direction,
        input.resource,
        itemIds.slice(start, start + chunkSize),
      ],
    );
    for (const row of rows) owned.add(String(row.item_id));
  }
  return owned;
}

/** What a selection costs, priced before any work starts. */
export type OwnedCreditsQuote = {
  /** Items in the selection. */
  selected: number;
  /** Already migrated in an earlier run; these are free. */
  alreadyOwned: number;
  /** Items that would be charged if they land successfully. */
  billable: number;
  balance: number;
  affordable: boolean;
};

export async function quoteOwnedCredits(
  input: { userId: string; project: string } & ItemScope & {
      itemIds: string[];
    },
): Promise<OwnedCreditsQuote> {
  const selected = normalizeItemIds(input.itemIds);
  // Neither read depends on the other, so they do not have to be serialised.
  const [owned, balance] = await Promise.all([
    getOwnedItemIds({ ...input, itemIds: selected }),
    getUserCreditBalance(input.userId),
  ]);
  const billable = selected.length - owned.size;
  return {
    selected: selected.length,
    alreadyOwned: owned.size,
    billable,
    balance,
    affordable: billable <= balance,
  };
}

export type SettledCredits = {
  /** Credits actually taken for items this run newly claimed. */
  charged: number;
  /** Delivered items that an earlier run had already claimed. */
  free: number;
  /** Items that never reached the destination, so were not charged for. */
  notDelivered: number;
  balance: number;
  /** How far the charge fell short of the balance that was available. */
  shortfall: number;
  /** False when there was nothing to charge, so no ledger row was written. */
  settled: boolean;
};

/**
 * Charges for items that actually reached the destination.
 *
 * Safe to call repeatedly for the same work: the first call claims ownership of
 * the delivered items, and every later call claims nothing and charges nothing.
 * That is what stops a retried job, or a second flow covering the same items,
 * from billing the user twice.
 */
export async function settleOwnedItemCredits(input: {
  userId: string;
  project: string;
  scope: ItemScope;
  /** Written to the ledger as `reference`, so a charge traces back to its job. */
  reference: string;
  /** Ledger row type, e.g. "EXPORT" or "IMPORT". */
  ledgerType: string;
  description: string;
  /** Items that landed. Anything that failed or was skipped is not here. */
  deliveredItemIds: readonly unknown[];
  /** Size of the whole batch, so undelivered items can be reported. */
  totalItems: number;
}): Promise<SettledCredits> {
  const delivered = normalizeItemIds(input.deliveredItemIds);
  const notDelivered = Math.max(0, input.totalItems - delivered.length);

  if (delivered.length === 0) {
    return {
      charged: 0,
      free: 0,
      notDelivered: input.totalItems,
      balance: await getUserCreditBalance(input.userId),
      shortfall: 0,
      settled: false,
    };
  }

  // One statement: claim the items, debit the balance, and write the ledger row.
  // `ON CONFLICT DO NOTHING` is what makes this idempotent — a repeated settle
  // inserts no ownership rows, so the count it debits is zero.
  //
  // The user id is compared against a uuid column in more than one clause, so it
  // is cast explicitly. Left uncast, Postgres infers $1 as text from its first
  // use and rejects the whole statement with
  // "column user_id is of type uuid but expression is of type text".
  const rows = await pool.query(
    `WITH claimed AS (
       INSERT INTO exported_item_ownership
         (user_id, project, direction, resource, item_id, first_job_id)
       SELECT $1::uuid, $2, $3, $4, item_id, NULL
         FROM UNNEST($5::text[]) AS item_id
       ON CONFLICT (user_id, project, direction, resource, item_id) DO NOTHING
       RETURNING item_id
     ),
     newly_owned AS (
       SELECT COUNT(*)::int AS count FROM claimed
     ),
     debited AS (
       UPDATE user_credit_balances
          SET balance = GREATEST(balance - (SELECT count FROM newly_owned), 0),
              updated_at = NOW()
        WHERE user_id = $1::uuid
          AND (SELECT count FROM newly_owned) > 0
        RETURNING balance
     )
     INSERT INTO credit_ledger
       (user_id, amount, type, reference, balance_after, description,
        payment_method, payment_provider, transaction_id, payment_status)
     SELECT $1::uuid, (SELECT count FROM newly_owned), $6, $7, debited.balance,
            $8, NULL, NULL, NULL, 'COMPLETED'
       FROM newly_owned, debited
      WHERE (SELECT count FROM newly_owned) > 0
     RETURNING amount, balance_after`,
    [
      input.userId,
      input.project,
      input.scope.direction,
      input.scope.resource,
      delivered,
      input.ledgerType,
      input.reference,
      input.description,
    ],
  );

  const charged = Number(rows[0]?.amount ?? 0);
  const balance = rows[0]
    ? Number(rows[0].balance_after)
    : await getUserCreditBalance(input.userId);
  return {
    charged,
    // Delivered, but already owned by an earlier run.
    free: delivered.length - charged,
    notDelivered,
    balance,
    shortfall: Math.max(0, charged - balance),
    settled: charged > 0,
  };
}

/**
 * Trims, drops blanks and de-duplicates a selection.
 *
 * Ids arrive from a table selection, an import payload and a URL, so they are not

/**
 * Records ownership for work that was already paid for up front (the export
 * pipeline deducts before it writes), so later runs recognise it as free.
 * Retries are idempotent.
 */
export async function claimItemOwnership(input: {
  userId: string;
  project: string;
  scope: ItemScope;
  itemIds: readonly unknown[];
  /** Job the items were delivered under, or null when there is no such job. */
  jobId: string | null;
}): Promise<void> {
  const itemIds = normalizeItemIds(input.itemIds);
  if (itemIds.length === 0) return;

  await pool.query(
    `INSERT INTO exported_item_ownership
      (user_id, project, direction, resource, item_id, first_job_id)
     SELECT $1, $2, $3, $4, item_id, $5
     FROM UNNEST($6::text[]) AS item_id
     ON CONFLICT (user_id, project, direction, resource, item_id) DO NOTHING`,
    [
      input.userId,
      input.project,
      input.scope.direction,
      input.scope.resource,
      input.jobId,
      itemIds,
    ],
  );
}

export function normalizeItemIds(itemIds: readonly unknown[]): string[] {
  return Array.from(
    new Set(itemIds.map((id) => String(id).trim()).filter(Boolean)),
  );
}
