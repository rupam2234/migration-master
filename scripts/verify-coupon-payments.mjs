import { neon } from "@neondatabase/serverless";
import { loadDatabaseEnv } from "./db-env.mjs";

loadDatabaseEnv();

const sql = neon(process.env.DATABASE_URL);

async function main() {
  const payments = await sql`
    SELECT pt.id, pt.user_id, pt.credits_requested, pt.amount_usd, pt.amount_inr,
           pt.original_amount_usd, pt.original_amount_inr, pt.discount_amount_usd,
           pt.discount_amount_inr, pt.coupon_code, pt.coupon_id, pt.is_free,
           pt.status, pt.created_at
    FROM payment_transactions pt
    ORDER BY pt.created_at DESC
  `;
  console.log(`Payment transactions: ${payments.length}`);
  payments.forEach(p => {
    const discount = p.discount_amount_usd ? ` (discount: $${(p.discount_amount_usd/100).toFixed(2)})` : '';
    const free = p.is_free ? ' [FREE]' : '';
    console.log(`  #${p.id} | $${(p.amount_usd/100).toFixed(2)} | ${p.coupon_code ?? 'no coupon'}${discount}${free} | ${p.status}`);
  });
}

main().catch(console.error);