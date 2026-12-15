import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { getRedisClient, pool, resend } from "@/lib";
import { requireUser } from "@/lib/api";

/**
 * Support requests raised from inside the dashboard.
 *
 * Deliberately lightweight: the ticket is an email to the support inbox, not a
 * row in a table. The export job id travels with it, so support can look the
 * job up instead of asking the merchant to describe what happened.
 */

// Where submissions land. Kept in sync with the public contact form.
const TO_EMAIL = "support@migrationmaster.online";
// A separate heads-up copy, mirroring the contact form's behaviour.
const PERSONAL_EMAIL = "rupam.krishna999@gmail.com";
// Must be a domain/address verified in the Resend dashboard.
const FROM_EMAIL = "Migration Master <notifications@migrationmaster.online>";

const CATEGORIES = {
  export_issue: "Export failed or produced a broken file",
  data_quality: "Wrong or missing data in the export",
  billing: "Billing, credits or refunds",
  question: "General question",
  other: "Something else",
} as const;

type CategoryKey = keyof typeof CATEGORIES;

// Reference alphabet without I/L/O/0/1 — the reference is read aloud to
// support, so visually ambiguous characters are left out.
const REFERENCE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Short, quotable ticket id. The email is the record, so this is the only id. */
function ticketReference(): string {
  const bytes = randomBytes(6);
  let out = "";
  // Indexed rather than iterated: the project targets ES5, where a Buffer is
  // not directly iterable.
  for (let index = 0; index < bytes.length; index++)
    out += REFERENCE_ALPHABET[bytes[index] % REFERENCE_ALPHABET.length];
  return `MM-${out}`;
}

/**
 * Trims user text and drops control characters, so a pasted blob cannot break
 * the plain-text email body.
 */
function clean(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  const printable = Array.from(value)
    .filter((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 || character === "\n" || character === "\t";
    })
    .join("");
  return printable.trim().slice(0, maxLength);
}

const RATE_WINDOW_SECONDS = 600;
const RATE_MAX_PER_WINDOW = 5;

/**
 * Caps how many requests one account can send per window.
 *
 * Redis is an optimisation, never a dependency: an outage degrades the limit
 * but must never stop a merchant from reaching support.
 */
async function withinRateLimit(userId: string): Promise<boolean> {
  try {
    const client = await getRedisClient();
    const bucket = Math.floor(Date.now() / (RATE_WINDOW_SECONDS * 1000));
    const key = `support-ticket:${userId}:${bucket}`;
    const current = Number((await client.get(key)) ?? "0");
    if (!Number.isFinite(current) || current >= RATE_MAX_PER_WINDOW)
      return false;
    await client.set(key, String(current + 1), { EX: RATE_WINDOW_SECONDS });
    return true;
  } catch {
    return true;
  }
}

// The job id is a UUID. A malformed one would make Postgres throw on the cast
// instead of simply not matching, so it is rejected before the lookup.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ExportJobContext = {
  id: string;
  status: string;
  error: string | null;
  resource: string;
  resource_label: string | null;
  direction: string;
  project: string;
  total_items: number;
  processed_batches: number;
  total_batches: number;
  created_at: string;
};

/**
 * Reads the export job the request is about.
 *
 * The lookup is scoped to the requesting user: support gets the job's real
 * status, and a merchant cannot attach somebody else's export id to a ticket.
 */
async function findOwnedExportJob(
  jobId: string,
  userId: string,
): Promise<ExportJobContext | null> {
  const result = await pool.query(
    `SELECT id, status, error, resource, resource_label, direction, project,
            total_items, processed_batches, total_batches, created_at
       FROM export_pipeline_jobs
      WHERE id = $1 AND user_id = $2`,
    [jobId, userId],
  );
  return (result[0] as ExportJobContext | undefined) ?? null;
}

export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (error) return error;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) ?? {};
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request." },
      { status: 400 },
    );
  }

  const message = clean(body.message, 5000);
  if (message.length < 10) {
    return NextResponse.json(
      {
        ok: false,
        error: "Please describe the issue in a little more detail.",
      },
      { status: 400 },
    );
  }

  const category = (
    typeof body.category === "string" &&
    Object.prototype.hasOwnProperty.call(CATEGORIES, body.category)
      ? body.category
      : "other"
  ) as CategoryKey;
  const subject = clean(body.subject, 200);
  const exportJobId = clean(body.exportJobId, 64);
  const project = clean(body.project, 120);
  const resource = clean(body.resource, 60);
  const direction = clean(body.direction, 40);
  const reportedError = clean(body.errorMessage, 500);

  if (!(await withinRateLimit(user.id))) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "You’ve sent several requests already. Please wait a few minutes and try again.",
      },
      { status: 429 },
    );
  }

  let job: ExportJobContext | null = null;
  if (exportJobId) {
    if (!UUID_PATTERN.test(exportJobId)) {
      return NextResponse.json(
        { ok: false, error: "That export id doesn’t look right." },
        { status: 400 },
      );
    }
    try {
      job = await findOwnedExportJob(exportJobId, user.id);
    } catch (error) {
      console.error("Support ticket job lookup failed:", error);
      return NextResponse.json(
        {
          ok: false,
          error: "We couldn’t look up that export. Please try again in a moment.",
        },
        { status: 500 },
      );
    }
    if (!job) {
      return NextResponse.json(
        {
          ok: false,
          error: "We couldn’t find that export for your account.",
        },
        { status: 404 },
      );
    }
  }

  const reference = ticketReference();
  const lines = [
    `Ticket: ${reference}`,
    `Name: ${user.name}`,
    `Email: ${user.email}`,
    `Category: ${CATEGORIES[category]}`,
    project ? `Project: ${project}` : null,
    resource ? `Resource: ${resource}` : null,
    direction ? `Direction: ${direction}` : null,
    job ? `Export ID: ${job.id}` : exportJobId ? `Export ID: ${exportJobId}` : null,
    job ? `Export status: ${job.status}` : null,
    job?.error ? `Export error: ${job.error}` : null,
    job
      ? `Export progress: ${job.processed_batches}/${job.total_batches} batches, ${job.total_items} items`
      : null,
    job ? `Export created: ${job.created_at}` : null,
    reportedError ? `Reported error: ${reportedError}` : null,
    subject ? `Subject: ${subject}` : null,
    "",
    message,
  ].filter((line): line is string => line !== null && line !== "");

  const exportLabel = resource || job?.resource_label || job?.resource || "export";
  const emailSubject = `Support ticket ${reference} — ${exportLabel}${
    job ? ` (${job.id})` : ""
  }`;
  const text = lines.join("\n");

  try {
    // The support inbox is the real copy; the personal one is a heads-up.
    // Sending them in parallel keeps one failing from blocking the other.
    const supportEmail = resend.emails.send({
      from: FROM_EMAIL,
      to: TO_EMAIL,
      replyTo: user.email,
      subject: emailSubject,
      text,
    });
    const personalEmail = resend.emails.send({
      from: FROM_EMAIL,
      to: PERSONAL_EMAIL,
      replyTo: user.email,
      subject: `[important] ${emailSubject}`,
      text,
    });

    const results = await Promise.allSettled([supportEmail, personalEmail]);
    if (results[0].status === "rejected") throw results[0].reason;
  } catch (error) {
    console.error("Support ticket error:", error);
    return NextResponse.json(
      {
        ok: false,
        error: "We couldn’t send your request. Please try again in a moment.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, reference });
}
