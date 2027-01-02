import { resend } from "./resend";

/**
 * Admin notification emails.
 *
 * All functions are fire-and-forget: they return a promise that resolves when
 * the send is accepted by Resend, but they never throw — failures are logged
 * and swallowed so a notification error can never break the user flow.
 *
 * Recipients are configured via environment variables with sensible defaults.
 */
const ADMIN_EMAIL =
  process.env.ADMIN_NOTIFICATION_EMAIL ?? "admin@migrationmaster.online";
const PERSONAL_EMAIL =
  process.env.ADMIN_PERSONAL_EMAIL ?? "rupam.krishna999@gmail.com";
const FROM_EMAIL =
  process.env.ADMIN_FROM_EMAIL ??
  "Migration Master <notifications@migrationmaster.online>";

async function send(
  to: string | string[],
  subject: string,
  html: string,
  text?: string,
) {
  try {
    await resend.emails.send({
      from: FROM_EMAIL,
      to: Array.isArray(to) ? to : [to],
      subject,
      html,
      text,
    });
  } catch (err) {
    console.error("Admin notification failed:", err);
  }
}

function formatCurrency(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export async function notifyCreditPurchase(input: {
  userId: string;
  userEmail: string;
  credits: number;
  amount: number;
  currency: string;
  isFree: boolean;
  couponCode?: string | null;
}) {
  const { userId, userEmail, credits, amount, currency, isFree, couponCode } =
    input;
  const subject = isFree
    ? `Free credit grant: ${credits} credits`
    : `Credit purchase: ${credits} credits (${formatCurrency(amount, currency)})`;

  const html = `
    <h2>${subject}</h2>
    <p><strong>User:</strong> ${userEmail} (${userId})</p>
    <p><strong>Credits:</strong> ${credits.toLocaleString()}</p>
    <p><strong>Amount:</strong> ${isFree ? "FREE" : formatCurrency(amount, currency)}</p>
    <p><strong>Currency:</strong> ${currency.toUpperCase()}</p>
    ${couponCode ? `<p><strong>Coupon:</strong> ${couponCode}</p>` : ""}
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;

  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}

export async function notifySignup(input: {
  userId: string;
  name: string;
  email: string;
}) {
  const { userId, name, email } = input;
  const subject = `New signup: ${name}`;
  const html = `
    <h2>New user registered</h2>
    <p><strong>Name:</strong> ${name}</p>
    <p><strong>Email:</strong> ${email}</p>
    <p><strong>User ID:</strong> ${userId}</p>
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;
  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}

export async function notifyExportComplete(input: {
  userId: string;
  userEmail: string;
  project: string;
  itemsExported: number;
  creditsCharged: number;
}) {
  const { userId, userEmail, project, itemsExported, creditsCharged } = input;
  const subject = `Export completed: ${project}`;
  const html = `
    <h2>Export completed</h2>
    <p><strong>User:</strong> ${userEmail} (${userId})</p>
    <p><strong>Project:</strong> ${project}</p>
    <p><strong>Items exported:</strong> ${itemsExported.toLocaleString()}</p>
    <p><strong>Credits charged:</strong> ${creditsCharged.toLocaleString()}</p>
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;
  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}

export async function notifyMigrationComplete(input: {
  userId: string;
  userEmail: string;
  project: string;
  direction: "shopify_to_wp" | "wp_to_shopify";
  resources: string[];
  itemsImported: number;
}) {
  const { userId, userEmail, project, direction, resources, itemsImported } =
    input;
  const subject = `Migration completed: ${project}`;
  const html = `
    <h2>Migration completed</h2>
    <p><strong>User:</strong> ${userEmail} (${userId})</p>
    <p><strong>Project:</strong> ${project}</p>
    <p><strong>Direction:</strong> ${direction === "shopify_to_wp" ? "Shopify → WordPress" : "WordPress → Shopify"}</p>
    <p><strong>Resources:</strong> ${resources.join(", ")}</p>
    <p><strong>Items imported:</strong> ${itemsImported.toLocaleString()}</p>
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;
  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}

export async function notifyPaymentFailed(input: {
  userId: string;
  userEmail: string;
  amount: number;
  currency: string;
  reason: string;
  transactionId?: string;
}) {
  const { userId, userEmail, amount, currency, reason, transactionId } = input;
  const subject = `⚠ Payment failed: ${formatCurrency(amount, currency)}`;
  const html = `
    <h2>Payment failed</h2>
    <p><strong>User:</strong> ${userEmail} (${userId})</p>
    <p><strong>Amount:</strong> ${formatCurrency(amount, currency)}</p>
    <p><strong>Reason:</strong> ${reason}</p>
    ${transactionId ? `<p><strong>Transaction ID:</strong> ${transactionId}</p>` : ""}
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;
  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}

export async function notifyHighValueSignup(input: {
  userId: string;
  email: string;
  estimatedCredits: number;
}) {
  const { userId, email, estimatedCredits } = input;
  const subject = `High-value prospect: ${estimatedCredits.toLocaleString()} credits estimated`;
  const html = `
    <h2>High-value signup</h2>
    <p><strong>Email:</strong> ${email}</p>
    <p><strong>User ID:</strong> ${userId}</p>
    <p><strong>Estimated credits:</strong> ${estimatedCredits.toLocaleString()}</p>
    <p><strong>Time:</strong> ${new Date().toISOString()}</p>
  `;
  await send([ADMIN_EMAIL, PERSONAL_EMAIL], subject, html);
}
