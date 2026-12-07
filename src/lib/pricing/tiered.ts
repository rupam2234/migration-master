export const TIERED_PRICING = {
  tier1Limit: 500,
  tier1Rate: 0.15,
  tier2Limit: 5000,
  tier2Rate: 0.1,
  tier3Rate: 0.05,
};

/**
 * Calculate the displayed export estimate using the same flat per-credit
 * pricing as the checkout flow. The selected tier rate applies to the whole
 * credit quantity; the destination import step is still performed by the user.
 */
export function calculateTieredPrice(count: number): number {
  const safeCount = Math.max(0, Math.floor(count || 0));
  const rate =
    safeCount <= TIERED_PRICING.tier1Limit
      ? TIERED_PRICING.tier1Rate
      : safeCount <= TIERED_PRICING.tier2Limit
        ? TIERED_PRICING.tier2Rate
        : TIERED_PRICING.tier3Rate;

  return safeCount * rate;
}
