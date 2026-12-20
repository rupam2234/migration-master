import pool from "./db";

export interface PaymentMethod {
  id: string;
  type: "UPI" | "CARD" | "PAYPAL";
  provider: "RAZORPAY" | "PAYPAL";
  displayName: string;
  icon: string;
  description: string;
}

export interface PricingTier {
  id: number;
  tierName: string;
  minCredits: number;
  maxCredits: number;
  unitPriceUsd: number; // in cents
  unitPriceInr: number; // in paise
}

export interface CreatePaymentRequest {
  creditsRequested: number;
  paymentMethod: PaymentMethod;
  userId: string;
}

export interface PaymentTransaction {
  id: string;
  userId: string;
  paymentMethod: PaymentMethod;
  creditsRequested: number;
  amountUsd: number;
  amountInr: number;
  currency: string;
  unitPriceUsd: number;
  unitPriceInr: number;
  status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  createdAt: Date;
  completedAt?: Date;
}

export const CREDIT_PRICING_TIERS = [
  {
    id: 1,
    tierName: "Standard",
    minCredits: 1,
    maxCredits: 500,
    unitPriceUsd: 15,
    unitPriceInr: 1245,
  },
  {
    id: 2,
    tierName: "Volume",
    minCredits: 501,
    maxCredits: 5000,
    unitPriceUsd: 10,
    unitPriceInr: 830,
  },
  {
    id: 3,
    tierName: "High volume",
    minCredits: 5001,
    maxCredits: 999999,
    unitPriceUsd: 5,
    unitPriceInr: 415,
  },
] as const;

// The canonical pricing is code-owned. Do not require a database table for
// these fixed business rules; this also prevents duplicate migration rows.
export async function getPricingTiers(): Promise<PricingTier[]> {
  return CREDIT_PRICING_TIERS.map((tier) => ({ ...tier }));
}

// Calculate total price for requested credits using flat applicable-tier pricing
export function calculateCreditPrice(credits: number): {
  totalUsd: number;
  totalInr: number;
  breakdown: any[];
} {
  const activeTier =
    credits <= 500
      ? { rateUsd: 15, rateInr: 1245 } // $0.15, ₹12.45
      : credits <= 5000
        ? { rateUsd: 10, rateInr: 830 } // $0.10, ₹8.30
        : { rateUsd: 5, rateInr: 415 }; // $0.05, ₹4.15

  const totalUsd = credits * activeTier.rateUsd;
  const totalInr = credits * activeTier.rateInr;

  const breakdown = [
    {
      tier: 1,
      max: 999999,
      rateUsd: activeTier.rateUsd,
      rateInr: activeTier.rateInr,
      credits,
      amountUsd: totalUsd,
      amountInr: totalInr,
    },
  ];

  return {
    totalUsd,
    totalInr,
    breakdown,
  };
}

// Get user's country and determine if they're Indian
export async function getUserLocation(
  userId: string,
): Promise<{ isIndian: boolean; countryCode?: string }> {
  const rows = await pool.query(
    "SELECT country_code FROM users WHERE id = $1",
    [userId],
  );

  const countryCode = rows[0]?.country_code;
  const isIndian = countryCode === "IN" || !countryCode; // Default to Indian if no country code

  return { isIndian, countryCode };
}

// Get available payment methods based on user location
// ids match what UI sends: 'paypal' and 'razorpay'.
export function getAvailablePaymentMethods(
  isIndianUser: boolean,
): PaymentMethod[] {
  if (isIndianUser) {
    return [
      {
        id: "razorpay",
        type: "CARD",
        provider: "RAZORPAY",
        displayName: "Razorpay",
        icon: "💳",
        description: "UPI and cards",
      },
    ];
  }
  return [
    {
      id: "razorpay",
      type: "CARD",
      provider: "RAZORPAY",
      displayName: "Razorpay",
      icon: "💳",
      description: "UPI and cards",
    },
  ];
}

// Resolve the currently supported payment provider. PayPal is intentionally
// not accepted while Razorpay-only checkout is enabled.
export function resolvePaymentMethod(
  paymentMethodId: string,
  isIndianUser: boolean,
): PaymentMethod | undefined {
  void isIndianUser;
  const normalized = (paymentMethodId || "").toLowerCase().trim();
  if (
    normalized !== "razorpay" &&
    normalized !== "upi" &&
    normalized !== "card"
  ) {
    return undefined;
  }

  return {
    id: "razorpay",
    type: "CARD",
    provider: "RAZORPAY",
    displayName: "Razorpay",
    icon: "💳",
    description: "UPI and cards",
  };
}
