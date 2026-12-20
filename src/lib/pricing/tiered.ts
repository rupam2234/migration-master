export const TIERED_PRICING = {
  tier1Limit: 500,
  tier1Rate: 0.15,
  tier2Limit: 5000,
  tier2Rate: 0.1,
  tier3Rate: 0.05,
};

export interface TieredBreakdownRow {
  tier: 1 | 2 | 3;
  tierLabel: string;
  rate: number;
  items: number;
  amount: number;
}

export interface TieredEstimate {
  total: number;
  /** Effective rate across the whole quantity (total / count), 0 when count is 0. */
  effectiveRate: number;
  /** The tier the quantity falls into (1, 2 or 3). */
  activeTier: 1 | 2 | 3;
  /** Per-tier slices, in pricing order. */
  breakdown: TieredBreakdownRow[];
}

/**
 * Calculate the export estimate for a quantity of items.
 *
 * Uses flat applicable-tier pricing, matching the payment routes:
 *   - 1-500 items:    $0.15 per item (the whole quantity)
 *   - 501-5,000 items: $0.10 per item (the whole quantity)
 *   - 5,001+ items:   $0.05 per item (the whole quantity)
 *
 * The applicable tier is decided by the total item count, and the same rate
 * applies to every item in the order. The backend
 * (`calculateCreditPrice` in `payment-system.ts`) is the authoritative source
 * for how customers are charged; the display maths mirror it.
 */
export function calculateTieredEstimate(count: number): TieredEstimate {
  const safeCount = Math.max(0, Math.floor(count || 0));
  const activeTier =
    safeCount <= TIERED_PRICING.tier1Limit
      ? 1
      : safeCount <= TIERED_PRICING.tier2Limit
        ? 2
        : 3;
  const rate =
    activeTier === 1
      ? TIERED_PRICING.tier1Rate
      : activeTier === 2
        ? TIERED_PRICING.tier2Rate
        : TIERED_PRICING.tier3Rate;

  const total = safeCount * rate;
  const breakdown: TieredBreakdownRow[] =
    safeCount > 0
      ? [
          {
            tier: activeTier,
            tierLabel: `Tier ${activeTier}`,
            rate,
            items: safeCount,
            amount: total,
          },
        ]
      : [];

  return {
    total,
    effectiveRate: safeCount > 0 ? rate : 0,
    activeTier,
    breakdown,
  };
}

/** Total-only convenience wrapper around the flat-tier estimate. */
export function calculateTieredPrice(count: number): number {
  return calculateTieredEstimate(count).total;
}
