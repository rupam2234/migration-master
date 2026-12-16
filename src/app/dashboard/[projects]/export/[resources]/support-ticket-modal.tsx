"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckCircle2Icon, CopyIcon, LifeBuoyIcon, XIcon } from "lucide-react";
import { AnimatedLoadingText } from "@/components/animated-loading-text";
import { Button } from "@/components/ui/button";

/** Everything the page already knows about the export a request is about. */
export type SupportTicketContext = {
  /** The export job the request belongs to, when one has run. */
  exportJobId?: string | null;
  project?: string | null;
  resource?: string | null;
  direction?: string | null;
  /** The error currently on screen, if any. */
  errorMessage?: string | null;
};

const CATEGORIES = [
  { value: "export_issue", label: "Export failed or produced a broken file" },
  { value: "data_quality", label: "Wrong or missing data in the export" },
  { value: "billing", label: "Billing, credits or refunds" },
  { value: "question", label: "General question" },
  { value: "other", label: "Something else" },
] as const;

const MIN_MESSAGE_LENGTH = 10;

/** One labelled line in the "attached to this request" block. */
function ContextRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-primary/45">{label}</dt>
      <dd className="min-w-0 break-all text-right text-primary/75">
        {children}
      </dd>
    </div>
  );
}

/**
 * Support request form for the export screen.
 *
 * The merchant never types an export id: the page passes the id of the run it
 * is looking at, and the server resolves it to the job's real status before
 * the request reaches the team.
 */
export function SupportTicketModal({
  open,
  onOpenChange,
  context,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: SupportTicketContext;
}) {
  const [category, setCategory] = useState<string>("export_issue");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [reference, setReference] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  // A fresh form per opening: a half-written ticket from an earlier visit
  // must not reappear on top of a new one.
  useEffect(() => {
    if (!open) return;
    setCategory("export_issue");
    setSubject("");
    setMessage("");
    setReference(null);
    setError(null);
    setCopied(false);
    const timer = setTimeout(() => messageRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [open]);

  // Escape closes the dialog unless a request is in flight.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !sending) onOpenChange(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sending, onOpenChange]);

  const copyExportId = async () => {
    if (!context.exportJobId) return;
    try {
      await navigator.clipboard.writeText(context.exportJobId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError(
        "Couldn’t copy the export id. Please select and copy it manually.",
      );
    }
  };

  const submit = async () => {
    if (message.trim().length < MIN_MESSAGE_LENGTH) {
      setError("Please describe the issue in a little more detail.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/support-tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          subject,
          message,
          exportJobId: context.exportJobId ?? null,
          project: context.project ?? null,
          resource: context.resource ?? null,
          direction: context.direction ?? null,
          errorMessage: context.errorMessage ?? null,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          body?.error ?? "We couldn’t send your request. Please try again.",
        );
      }
      setReference(body?.reference ?? null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "We couldn’t send your request. Please try again.",
      );
    } finally {
      setSending(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-3"
      role="dialog"
      aria-modal="true"
      aria-labelledby="support-ticket-title"
      onMouseDown={() => {
        if (!sending) onOpenChange(false);
      }}
    >
      <div
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-primary/10 px-5 py-4">
          <div>
            <h2
              id="support-ticket-title"
              className="flex items-center gap-2 text-sm font-semibold text-primary/90"
            >
              <LifeBuoyIcon className="h-4 w-4 text-primary/60" />
              {reference ? "Request sent" : "Report an issue"}
            </h2>
            <p className="mt-1 text-xs text-primary/50">
              {reference
                ? "Our team will reply to the email on your account."
                : "Tell us what went wrong! the export details are attached automatically."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="rounded-md p-1 text-primary/40 transition-colors hover:bg-primary/5 hover:text-primary/70"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {reference ? (
          <div className="px-5 py-6">
            <p className="flex items-center gap-2 text-sm font-medium text-emerald-600">
              <CheckCircle2Icon className="h-4 w-4" />
              Thanks — we’ve got it.
            </p>
            <p className="mt-2 text-xs text-primary/60">
              Your reference is{" "}
              <span className="font-mono font-semibold text-primary/90">
                {reference}
              </span>
              . Quote it in any follow-up so we can find this thread quickly.
            </p>
            <div className="mt-5 flex justify-end">
              <Button size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="rounded-lg border border-primary/10 bg-primary/[0.04] p-3">
                <p className="text-xs font-medium text-primary/70">
                  Attached to this request
                </p>
                <dl className="mt-2 space-y-1.5 text-xs">
                  <ContextRow label="Export ID">
                    {context.exportJobId ? (
                      <button
                        type="button"
                        onClick={() => void copyExportId()}
                        title={`Copy ${context.exportJobId}`}
                        className="inline-flex items-center gap-1 font-mono text-primary/80 underline-offset-2 hover:underline"
                      >
                        {copied ? "Copied!" : context.exportJobId}
                        <CopyIcon className="h-3 w-3 shrink-0" />
                      </button>
                    ) : (
                      <span className="text-primary/45">No export yet</span>
                    )}
                  </ContextRow>
                  <ContextRow label="Project">
                    {context.project ?? "—"}
                  </ContextRow>
                  <ContextRow label="Resource">
                    {context.resource ?? "—"}
                  </ContextRow>
                  <ContextRow label="Direction">
                    {context.direction ?? "—"}
                  </ContextRow>
                  {context.errorMessage && (
                    <ContextRow label="Last error">
                      <span className="text-red-600">
                        {context.errorMessage}
                      </span>
                    </ContextRow>
                  )}
                </dl>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <label
                    htmlFor="support-category"
                    className="block text-xs font-medium text-primary/70"
                  >
                    What is this about?
                  </label>
                  <select
                    id="support-category"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-primary/15 bg-white px-2.5 text-xs text-primary/85"
                  >
                    {CATEGORIES.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="support-subject"
                    className="block text-xs font-medium text-primary/70"
                  >
                    Subject <span className="text-primary/40">(optional)</span>
                  </label>
                  <input
                    id="support-subject"
                    value={subject}
                    onChange={(event) => setSubject(event.target.value)}
                    maxLength={200}
                    placeholder="Short summary"
                    className="mt-1 h-9 w-full rounded-md border border-primary/15 bg-white px-2.5 text-xs text-primary/85 placeholder:text-primary/30"
                  />
                </div>

                <div>
                  <label
                    htmlFor="support-message"
                    className="block text-xs font-medium text-primary/70"
                  >
                    What happened?
                  </label>
                  <textarea
                    id="support-message"
                    ref={messageRef}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    rows={5}
                    maxLength={5000}
                    placeholder="Tell us what you expected and what you got instead."
                    className="mt-1 w-full resize-y rounded-md border border-primary/15 bg-white px-2.5 py-2 text-xs text-primary/85 placeholder:text-primary/30"
                  />
                </div>

                {error && (
                  <p className="rounded-md border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-600">
                    {error}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-primary/10 px-5 py-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={sending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={() => void submit()}
                disabled={sending}
              >
                <AnimatedLoadingText
                  text={sending ? "Sending request" : "Send to support"}
                  loading={sending}
                />
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
