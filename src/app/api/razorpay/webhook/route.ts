import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import pool from "@/lib/db";

/**
 * Razorpay webhook endpoint.
 *
 * Razorpay sends server-to-server webhook events (e.g. `order.paid`,
 * `payment.captured`) so a purchase can be credited even when the client-side
 * /api/credits/verify call never lands (tab closed, lost connection, etc.).
 * This endpoint is idempotent: the completion statement only claims PENDING
 * rows, so repeated webhooks for the same payment are safe.
 *
 * Razorpay signs webhooks with the `X-Razorpay-Signature` header using
 * `RAZORPAY_SECRET`. The raw request body is verified as-is before any state
 * change. Because the webhook signature already proves the event came from
 * Razorpay, the client-side payment signature check used by
 * /api/credits/verify is not repeated here.
 */
export async function POST(req: NextRequest) {
  const signature = req.headers.get("x-razorpay-signature");
  const secret = process.env.RAZORPAY_SECRET;

  if (!secret) {
    console.error("Razorpay secret is not configured");
    return NextResponse.json(
      { success: false, error: "Server misconfigured" },
      { status: 500 },
    );
  }

  if (!signature) {
    return NextResponse.json(
      { success: false, error: "Missing Razorpay signature" },
      { status: 401 },
    );
  }

  const rawBody = await req.text();

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  if (expected !== signature) {
    return NextResponse.json(
      { success: false, error: "Invalid Razorpay signature" },
      { status: 401 },
    );
  }

  let body: {
    event?: string;
    payload?: {
      order?: { entity?: { id?: string } };
      payment?: { entity?: { id?: string } };
    };
  };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }
  const { event, payload } = body;
  const PAYMENT_SUCCESS_EVENTS = new Set([
    "order.paid",
    "payment.captured",
    "order.payment_captured",
  ]);

  if (!event || !PAYMENT_SUCCESS_EVENTS.has(event)) {
    return NextResponse.json({ success: true, ignored: true });
  }

  const orderId = payload?.order?.entity?.id;
  const paymentId = payload?.payment?.entity?.id;

  if (!orderId || !paymentId) {
    return NextResponse.json(
      { success: false, error: "Webhook payload missing order or payment id" },
      { status: 400 },
    );
  }
  try {
    const rows = await pool.query(
      `SELECT id, user_id, status, credits_requested, payment_provider
       FROM payment_transactions
       WHERE transaction_id = $1`,
      [orderId],
    );
    const transaction = rows[0];

    if (!transaction) {
      return NextResponse.json(
        { success: false, error: "Transaction not found for order" },
        { status: 404 },
      );
    }

    if (transaction.payment_provider !== "RAZORPAY") {
      return NextResponse.json(
        { success: false, error: "Not a Razorpay transaction" },
        { status: 400 },
      );
    }

    if (transaction.status === "COMPLETED") {
      return NextResponse.json({
        success: true,
        creditsAdded: Number(transaction.credits_requested),
        orderId,
        alreadyCompleted: true,
      });
    }

    if (transaction.status !== "PENDING") {
      return NextResponse.json(
        { success: false, error: "Transaction is " + transaction.status },
        { status: 400 },
      );
    }

    const completed = await pool.query(
      `WITH claimed AS (
         UPDATE payment_transactions
         SET status = 'COMPLETED', completed_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND status = 'PENDING' AND transaction_id = $2
         RETURNING user_id, credits_requested, payment_method,
                   payment_provider, transaction_id
       ), coupon_completed AS (
         UPDATE credit_coupon_redemptions r
         SET status = 'COMPLETED', completed_at = NOW()
         FROM claimed
         WHERE r.transaction_id = $1 AND r.status = 'RESERVED'
         RETURNING r.id
       ), credited AS (
         INSERT INTO user_credit_balances
           (user_id, balance, currency, updated_at)
         SELECT user_id, credits_requested, 'credits', NOW()
         FROM claimed
         ON CONFLICT (user_id) DO UPDATE
           SET balance = user_credit_balances.balance + EXCLUDED.balance,
               updated_at = NOW()
         RETURNING user_id, balance
       )
       INSERT INTO credit_ledger
         (user_id, amount, type, reference, balance_after, description,
          payment_method, payment_provider, transaction_id, payment_status)
       SELECT credited.user_id, claimed.credits_requested, 'PURCHASE', $1,
              credited.balance, $3, claimed.payment_method,
              claimed.payment_provider, claimed.transaction_id, 'COMPLETED'
       FROM claimed
       JOIN credited ON credited.user_id = claimed.user_id
       RETURNING amount`,
      [
        transaction.id,
        orderId,
        "Credit purchase: " + transaction.credits_requested + " credits",
      ],
    );

    if (!completed[0]) {
      const current = await pool.query(
        "SELECT status, credits_requested FROM payment_transactions WHERE id = $1",
        [transaction.id],
      );
      return current[0]?.status === "COMPLETED"
        ? NextResponse.json({
            success: true,
            creditsAdded: Number(current[0].credits_requested),
            orderId,
            alreadyCompleted: true,
          })
        : NextResponse.json(
            { success: false, error: "Transaction could not be claimed" },
            { status: 409 },
          );
    }

    return NextResponse.json({
      success: true,
      creditsAdded: Number(transaction.credits_requested),
      orderId,
    });
  } catch (error) {
    console.error("Razorpay webhook processing error:", error);
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error ? error.message : "Webhook processing failed",
      },
      { status: 500 },
    );
  }
}
