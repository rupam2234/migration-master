"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  CircleDashedIcon,
  LoaderIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AnimatedLoadingText } from "@/components/animated-loading-text";
import ToolTip from "@/components/theme/tooltip";
import { CreditPurchaseModal } from "@/app/dashboard/[projects]/export/[resources]/credit-purchase-modal";
import type { ImportResourceConfig } from "@/lib/import-resources";

/** One checked record, as trimmed by the preflight route for the browser. */
type CheckedRecord = {
  sourceId: string;
  title: string;
  imageCount: number;
  valid: boolean;
  issues?: Array<{
    code: string;
    message: string;
    severity: "error" | "warning";
  }>;
  fidelityStatus?: "EXACT" | "EQUIVALENT" | "PARTIAL" | "UNSUPPORTED";
};
type Preflight = {
  counts: { valid: number; invalid: number; warnings: number };
  records: CheckedRecord[];
  /** Shopify destination readiness for the direct-import direction. */
  shopify?: {
    connected: boolean;
    channelProvisioned: boolean;
    ready: boolean;
    reasons: string[];
    blogs: number;
    savedLocationOk: boolean;
    savedBlogOk: boolean;
  };
  /** Credit quote for the valid selection, returned by the preflight route. */
  credits?: {
    selected: number;
    alreadyOwned: number;
    billable: number;
    balance: number;
    affordable: boolean;
  };
};

/**
 * Sub-steps the connector records on every item, in order.
 *
 * These come from the shared resource config rather than being hard-coded here,
 * because a page has no media or variants and a product has no blog. The card
 * reads the stages the job actually reports, so each row can only advance when
 * the work behind it happened.
 */
type Stage = string;

type JobItem = {
  externalId: string;
  status: string;
  stage?: Stage | string | null;
  imagesExpected?: number | null;
  imagesAttached?: number | null;
  shopifyId: string | null;
  error: string | null;
};
type Job = {
  id: string;
  status: string;
  processed: number;
  totalItems: number;
  succeeded: number;
  updated?: number;
  failed: number;
  skipped?: number;
  /** Written to Shopify, but the connector is still waiting on its images. */
  verifying?: number;
  error: string | null;
  items?: JobItem[];
};

const RUNNING_STATES = ["QUEUED", "RUNNING"];

/**
 * The connector takes a bounded slice per call — several products, each with its
 * images uploaded and attached — so a tick legitimately takes a few seconds. The
 * gap between ticks is short enough that the card keeps moving, and `ticking`
 * keeps it showing ongoing work during a wait instead of appearing frozen and
 * then snapping to the end.
 */
const TICK_INTERVAL_MS = 1200;
const MAX_TICKS = 600;

/**
 * Maximum job ticks in flight from one browser at a time. The connector also
 * applies shared global/store/project limits, but the browser should not create
 * a large burst merely because an import contains many 25-item jobs.
 */
const MAX_TICK_REQUESTS_PER_ROUND = 3;

/**
 * Every step below maps to an event that really happened, never to a timer:
 * the batch was accepted, a job exists, items are landing in Shopify, the job
 * settled. Nothing is displayed before its underlying request resolves.
 */
type StepState = "pending" | "active" | "done" | "warning" | "failed";

function Step({
  state,
  label,
  meta,
}: {
  state: StepState;
  label: string;
  meta?: string;
}) {
  return (
    <li
      className={`flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] leading-tight ${
        state === "pending" ? "text-muted-foreground/50" : "text-foreground"
      }`}
    >
      {state === "active" ? (
        <LoaderIcon className="h-3 w-3 shrink-0 animate-spin text-primary" />
      ) : state === "done" ? (
        <CheckIcon className="h-3 w-3 shrink-0 text-emerald-600" />
      ) : state === "warning" ? (
        <TriangleAlertIcon className="h-3 w-3 shrink-0 text-amber-600" />
      ) : state === "failed" ? (
        <TriangleAlertIcon className="h-3 w-3 shrink-0 text-red-600" />
      ) : (
        <CircleDashedIcon className="h-3 w-3 shrink-0 text-muted-foreground/40" />
      )}
      <span className="truncate">{label}</span>
      {meta ? (
        <span className="tabular-nums text-muted-foreground">{meta}</span>
      ) : null}
    </li>
  );
}

export function ShopifyDirectImportPanel({
  projectName,
  enabled,
  active,
  resource,
  selectedIds,
  savedBlogId,
  savedCategoryMapping,
}: {
  projectName: string;
  /** Whether this project/resource can use the panel at all. */
  enabled: boolean;
  /**
   * Whether the direct-import tab is the one on screen.
   *
   * The panel stays mounted while the CSV tab is showing (it is only hidden), so
   * switching tabs does not throw away the locations, the saved location and the
   * product check. When it is merely hidden, imports keep running and this
   * stops polling, because ticking an unseen card just burns requests.
   */
  active: boolean;
  /**
   * Which resource is being imported. Everything resource-specific — the copy,
   * the stages, whether a location or a blog is required, the credit namespace —
   * comes from this one config rather than from branches in the component.
   */
  resource: ImportResourceConfig;
  selectedIds: string[];
  /** Previously saved blog ID for posts/articles, restored on mount. */
  savedBlogId?: string | null;
  /** Previously saved category → collection mapping, restored on mount. */
  savedCategoryMapping?: Record<string, string>;
}) {
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  // True once an import has consumed the current preflight, so the button
  // returns to "Check preflight" instead of offering another import on top of
  // a catalog check that predates the run.
  const [preflightStale, setPreflightStale] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // True while a tick request is outstanding. A tick is a real unit of work, so
  // the card has to show that it is waiting rather than looking idle.
  const [ticking, setTicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the import was refused for credits, so the card can explain how to
  // get under the limit instead of only reporting that it failed.
  const [creditBlock, setCreditBlock] = useState<{
    required: number;
    available: number;
    alreadyOwned: number;
  } | null>(null);
  const [creditModalOpen, setCreditModalOpen] = useState(false);
  // Target blog, required only for posts. There is no safe default, so an
  // article import cannot start until the merchant picks one.
  const [blogId, setBlogId] = useState("");
  const [blogs, setBlogs] = useState<{ id: string; title: string }[]>([]);
  const [categoryMapping] = useState<Record<string, string>>(
    savedCategoryMapping || {},
  );
  // Whether an import should create a redirect from the old WordPress URL to
  // the page it creates in Shopify. It is a merchant preference, so it is read
  // and stored here, on the SaaS side, and the import route turns it into a
  // per-item instruction for the connector.
  const [createRedirects, setCreateRedirects] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollGeneration = useRef(0);
  const preflightGeneration = useRef(0);
  const preflightKey = `${projectName}:${resource.key}`;
  const preflightKeyRef = useRef<string | null>(null);
  // Mirrors `active` for the polling loop, which must read the current value
  // without being re-created (and re-subscribed) on every tab switch.
  const isActive = useRef(active);
  isActive.current = active;
  // In-flight preflight requests, so a double-mounted effect (React StrictMode)
  // or a double click shares one request instead of re-crawling the catalog.
  const preflightInflight = useRef(new Map<string, Promise<void>>());

  // Async import lifecycle state (Step 6).
  // The idempotency key is stable for the same import operation so retries and
  // page refreshes reuse the same intent instead of creating a duplicate.
  const [clientKey, setClientKey] = useState<string | null>(null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [intentStatus, setIntentStatus] = useState<string | null>(null);
  // Lifecycle phase drives the card UI: idle → ingesting → finalizing → importing → done/failed
  const [phase, setPhase] = useState<
    "idle" | "ingesting" | "finalizing" | "importing" | "done" | "failed"
  >("idle");
  const storageKey = `mm-import:${projectName}:${resource.key}:${selectedIds
    .slice()
    .sort()
    .join(",")}`;
  const intentPollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentPollGeneration = useRef(0);
  // Tracks how many consecutive polls have seen FINALIZING. After roughly
  // FINALIZER_LEASE_MS (5 minutes) of polling at 3-second intervals, the
  // original finalizer's lease must have expired. Re-triggering finalization
  // is then safe: the backend will either re-acquire the expired lease or
  // return 409 if another finalizer is still active.
  const finalizingPollCount = useRef(0);
  const FINALIZING_STUCK_THRESHOLD = 100; // ~100 × 3s = ~5 minutes

  useEffect(() => {
    pollGeneration.current += 1;
    // Invalidate in-flight checks only when the resource actually changes. A
    // StrictMode remount re-runs this with the same key, and bumping there would
    // strand the response it is already waiting on.
    if (preflightKeyRef.current !== preflightKey) {
      preflightKeyRef.current = preflightKey;
      preflightGeneration.current += 1;
    }
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [preflightKey]);

  /**
   * Restores an in-flight import after refresh or tab switch so the merchant
   * sees the current state instead of a reset card. The idempotency key and
   * intent ID are stored in localStorage keyed by project + resource + selection.
   */
  useEffect(() => {
    const savedKey = localStorage.getItem(`${storageKey}:key`);
    if (savedKey && !clientKey) setClientKey(savedKey);

    const savedIntentId = localStorage.getItem(`${storageKey}:intentId`);
    if (savedIntentId && !intentId) {
      setIntentId(savedIntentId);
      intentPollGeneration.current += 1;
      void pollIntentStatus(savedIntentId, intentPollGeneration.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, clientKey, intentId]);

  /**
   * Reads the checked catalog.
   *
   * The response is served from the server-side catalog cache, so mounting the
   * panel is cheap: it never re-walks the source unless the cache was dropped by
   * an explicit refresh. Concurrent calls share one in-flight request — React
   * StrictMode double-invokes effects in development and the server cache does
   * not coalesce simultaneous misses, so without this a single page load crawled
   * the whole store twice.
   *
   * The cache key includes the resource, so switching between two resources on
   * the same project does not show one resource's records under another's.
   */
  const loadPreflight = useCallback(async () => {
    const generation = preflightGeneration.current;
    const existing = preflightInflight.current.get(preflightKey);
    if (existing) return existing;

    setPreflightStale(false);
    // Clear any previous error the moment the check starts, so the card shows
    // only what the merchant can see now instead of a stale failure alongside
    // a live re-check. A failed check re-sets the error below.
    setError(null);
    setPreflightBusy(true);
    const request = (async () => {
      try {
        const itemIdsParam =
          selectedIds.length > 0 ? `?itemIds=${selectedIds.join(",")}` : "";
        const response = await fetch(
          `/api/wordpress/migration/${resource.key}/preflight${itemIdsParam}`,
          {
            headers: { "x-projectName": projectName },
            cache: "no-store",
          },
        );
        const body = await response.json();
        if (!response.ok) throw new Error(body.message);
        if (generation === preflightGeneration.current)
          setPreflight(body as Preflight);
      } catch (err) {
        if (generation === preflightGeneration.current) {
          setError(
            err instanceof Error
              ? err.message
              : `Unable to check ${resource.labelPlural}`,
          );
        }
      } finally {
        preflightInflight.current.delete(preflightKey);
        // Unconditional: a superseded check must still hand the card back, or the
        // spinner outlives the request and the panel looks stuck.
        setPreflightBusy(false);
      }
    })();
    preflightInflight.current.set(preflightKey, request);
    return request;
  }, [
    preflightKey,
    projectName,
    resource.key,
    resource.labelPlural,
    selectedIds,
  ]);

  useEffect(() => {
    if (!enabled) return;
    setPreflight(null);
    setPreflightStale(false);
    setCreditBlock(null);
    setError(null);

    // Posts have no safe default blog, so the list is fetched and the merchant
    // chooses. A previously saved blog is restored; if none is saved but the
    // store has a single blog, that one is pre-selected.
    if (resource.requiresBlog) {
      fetch("/api/wordpress/migration/shopify/blogs", {
        headers: { "x-projectName": projectName },
      })
        .then((response) =>
          response.json().then((body) => {
            if (!response.ok) throw new Error(body.message);
            const blogList = body.blogs ?? [];
            setBlogs(blogList);
            if (
              savedBlogId &&
              blogList.some((b: { id: string }) => b.id === savedBlogId)
            ) {
              setBlogId(savedBlogId);
            } else if (blogList.length === 1) {
              setBlogId(blogList[0].id);
            }
          }),
        )
        .catch((err) =>
          setError(err instanceof Error ? err.message : "Unable to load blogs"),
        );
    }

    // The inventory location is chosen server-side (first active location, then
    // persisted), so there is no picker here.
  }, [
    enabled,
    projectName,
    resource.requiresBlog,
    resource.key,
    loadPreflight,
  ]);

  /**
   * Pick the import back up when the direct-import tab is reopened.
   *
   * The loop is paused while the panel is hidden, so without this a running
   * import would stall until the next visit — the card would show a frozen
   * progress bar that never advanced.
   */
  useEffect(() => {
    if (!active || !jobs.length) return;
    if (!jobs.some((job) => RUNNING_STATES.includes(job.status))) return;
    if (pollTimer.current) return;
    void driveJobs(jobs);
    // Re-runs only when the tab is shown again: `jobs` is intentionally read but
    // not watched, so an in-flight import does not restart the loop on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const saveBlog = async () => {
    if (!blogId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/wordpress/migration/shopify/blogs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-projectName": projectName,
        },
        body: JSON.stringify({ blogId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save blog");
    } finally {
      setBusy(false);
    }
  };

  // Persist blog choice so the merchant does not re-pick on every visit.
  // Only posts need this; no-op for other resources. A ref tracks the last
  // saved value so the effect only fires when blogId actually changes, not
  // on every render (the save function is recreated each render).
  const lastSavedBlogId = useRef<string>("");
  useEffect(() => {
    if (!resource.requiresBlog || !blogId || blogId === lastSavedBlogId.current)
      return;
    lastSavedBlogId.current = blogId;
    void saveBlog();
  }, [blogId, resource.requiresBlog]);

  // Initialize saved blog from props on mount.
  useEffect(() => {
    if (savedBlogId && savedBlogId !== blogId && blogs.length > 0) {
      const exists = blogs.some((b) => b.id === savedBlogId);
      if (exists) setBlogId(savedBlogId);
    }
  }, [savedBlogId, blogs, blogId]);

  // Only resources that had a public URL on the old site have a path to
  // redirect from. The resource config says which those are.
  const redirectCapable = resource.supportsRedirects;

  // The last value that was actually stored, so a failed save can put the
  // checkbox back where it was.
  const lastSavedRedirects = useRef(false);

  /** Loads the redirect preference the merchant chose earlier. */
  useEffect(() => {
    if (!enabled || !redirectCapable) return;
    let cancelled = false;
    fetch("/api/wordpress/migration/import-settings", {
      headers: { "x-projectName": projectName },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const value = data?.createRedirects === true;
        lastSavedRedirects.current = value;
        setCreateRedirects(value);
      })
      .catch(() => {
        // Non-fatal: the default is no redirects, and the merchant can still
        // turn them on.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, projectName, redirectCapable]);

  /** Stores the redirect preference the moment the merchant changes it. */
  const saveCreateRedirects = async (value: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/wordpress/migration/import-settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-projectName": projectName,
        },
        body: JSON.stringify({ createRedirects: value }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
      lastSavedRedirects.current = value;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save the redirect setting",
      );
      // The import must not run with a setting the merchant cannot see, so the
      // checkbox goes back to what is actually stored.
      setCreateRedirects(lastSavedRedirects.current);
    } finally {
      setBusy(false);
    }
  };

  // Persist category→collection mapping so the merchant does not re-map on every visit.
  // Only products/categories need this; no-op for other resources.
  const saveCategoryMapping = async () => {
    if (!categoryMapping || Object.keys(categoryMapping).length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/wordpress/migration/shopify/collections",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-projectName": projectName,
          },
          body: JSON.stringify({ categoryMapping }),
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save collection mapping",
      );
    } finally {
      setBusy(false);
    }
  };

  const lastSavedMapping = useRef<string>(
    JSON.stringify(savedCategoryMapping || {}),
  );
  useEffect(() => {
    if (resource.key !== "products" && resource.key !== "collections") return;
    const serialized = JSON.stringify(categoryMapping);
    if (serialized === lastSavedMapping.current) return;
    if (!categoryMapping || Object.keys(categoryMapping).length === 0) return;
    lastSavedMapping.current = serialized;
    void saveCategoryMapping();
  }, [categoryMapping, resource.key]);

  /**
   * Drives every in-flight job forward by one slice and renders what really
   * happened, so the card can advance a step at a time instead of waiting for a
   * single long request that already holds the final outcome. A job is only left
   * alone once the connector reports a terminal status.
   */
  const driveJobs = async (current: Job[], attempt = 0) => {
    const active = current.filter((job) => RUNNING_STATES.includes(job.status));
    if (active.length === 0) return;
    const generation = pollGeneration.current;
    if (attempt >= MAX_TICKS) {
      setError(
        "Import is taking longer than expected. Refresh to check the latest job status.",
      );
      return;
    }
    setTicking(true);
    try {
      // Tick failures are surfaced instead of being swallowed. A silently
      // discarded error left the card showing the previous state, so a real
      // connector failure looked like a stalled import.
      const next: Array<{ job: Job; failure: string | null }> = [];
      let nextJobIndex = 0;
      const workers = Array.from(
        {
          length: Math.min(MAX_TICK_REQUESTS_PER_ROUND, active.length),
        },
        async () => {
          while (nextJobIndex < active.length) {
            const job = active[nextJobIndex];
            nextJobIndex += 1;
            try {
              const response = await fetch(
                `/api/wordpress/migration/${resource.key}/import/${job.id}/tick`,
                {
                  method: "POST",
                  headers: { "x-projectName": projectName },
                  cache: "no-store",
                },
              );
              if (!response.ok) {
                const body = await response.json().catch(() => null);
                // Capacity pressure is temporary backpressure, not an import
                // failure. Keep the job unchanged and try it next round.
                if (response.status === 503) {
                  next.push({ job, failure: null });
                  continue;
                }
                next.push({
                  job,
                  failure:
                    body?.message ?? `Tick failed with HTTP ${response.status}`,
                });
                continue;
              }
              next.push({
                job: ((await response.json()).job ?? job) as Job,
                failure: null,
              });
            } catch (error) {
              // Keep driving the other jobs: one unreachable batch must not strand
              // the rest of the import.
              next.push({
                job,
                failure:
                  error instanceof Error
                    ? error.message
                    : "Tick request failed",
              });
            }
          }
        },
      );
      await Promise.all(workers);
      if (generation !== pollGeneration.current) return;
      const failures = next
        .map((entry) => entry.failure)
        .filter((message): message is string => Boolean(message));
      if (failures.length) setError(failures[0] as string);
      const merged = current.map(
        (job) =>
          next.find((candidate) => candidate.job.id === job.id)?.job ?? job,
      );
      setJobs(merged);
      setTicking(false);
      if (merged.some((job) => RUNNING_STATES.includes(job.status))) {
        // While the CSV tab is showing, stop the loop. The import itself is
        // unaffected — the jobs are picked back up on the way in — but there is
        // no reason to poll a card nobody is looking at. Returning to the tab
        // restarts it (see the `active` effect below).
        if (!isActive.current) return;
        pollTimer.current = setTimeout(
          () => void driveJobs(merged, attempt + 1),
          TICK_INTERVAL_MS,
        );
      } else {
        // All connector jobs reached a terminal state. The import is genuinely
        // done: retire the durable key so a new import of the same selection
        // gets a fresh idempotency key, and mark the phase so the card shows
        // completion instead of "still importing."
        setPhase("done");
        setPreflightStale(true);
        localStorage.removeItem(`${storageKey}:key`);
        localStorage.removeItem(`${storageKey}:intentId`);
        setClientKey(null);
        setIntentId(null);
      }
    } catch {
      setTicking(false);
      if (generation === pollGeneration.current)
        setError("Unable to refresh import status. Retrying shortly.");
    }
  };

  // After a successful credit purchase, re-run preflight so the card can
  // re-check affordability and show the Import button instead of Buy credits.
  const handleCreditPurchaseSuccess = async () => {
    setCreditModalOpen(false);
    void loadPreflight();
  };

  const handleCreditPurchaseCancelled = () => {
    setCreditModalOpen(false);
  };

  /**
   * Polls the intent status endpoint to learn the orchestration state
   * (INGESTING / FINALIZING / JOBS_CREATED / PARTIAL / FAILED) without
   * advancing any work. Safe to call repeatedly.
   */
  const pollIntentStatus = async (id: string, generation: number) => {
    try {
      const response = await fetch(
        `/api/wordpress/migration/${resource.key}/import/${id}/status`,
        {
          headers: { "x-projectName": projectName },
          cache: "no-store",
        },
      );
      if (!response.ok) {
        if (response.status === 404) {
          setError("Import intent not found");
          setPhase("failed");
        }
        return;
      }
      const body = await response.json();
      if (generation !== intentPollGeneration.current) return;
      setIntentStatus(body.status);
      setIntentId(body.intentId);
      localStorage.setItem(`${storageKey}:intentId`, body.intentId);

      // Reset the stuck counter whenever we leave FINALIZING.
      if (body.status !== "FINALIZING") {
        finalizingPollCount.current = 0;
      }

      if (body.status === "INGESTING") {
        await checkIngestionComplete(body.runId, generation);
      } else if (body.status === "FINALIZING") {
        setPhase("finalizing");
        finalizingPollCount.current += 1;
        if (finalizingPollCount.current >= FINALIZING_STUCK_THRESHOLD) {
          // Lease should have expired by now. Re-trigger finalization: the
          // backend will re-acquire the expired lease or return 409 if another
          // finalizer is still active. Either outcome is safe.
          void triggerFinalization(generation);
          return;
        }
        setTimeout(() => void pollIntentStatus(id, generation), 3000);
      } else if (body.status === "PARTIAL") {
        // PARTIAL means some connector jobs succeeded and others failed.
        // Existing connector jobs may still be running — we must resume them
        // on refresh instead of treating PARTIAL as immediately terminal.
        setPhase("importing");
        if (Array.isArray(body.batches)) {
          const jobStubs: Job[] = body.batches
            .filter(
              (b: { connectorJobId: string | null }) =>
                b.connectorJobId != null,
            )
            .map(
              (b: { connectorJobId: string | null; itemCount?: number }) =>
                ({
                  id: b.connectorJobId,
                  status: "QUEUED",
                  processed: 0,
                  totalItems: b.itemCount ?? 0,
                  succeeded: 0,
                  failed: 0,
                  error: null,
                }) as Job,
            );
          setJobs(jobStubs);
          const running = jobStubs.some((job) =>
            RUNNING_STATES.includes(job.status),
          );
          if (running) {
            void driveJobs(jobStubs);
          } else {
            // All jobs terminal but PARTIAL: some succeeded, some failed.
            setPhase("failed");
            setError(
              body.error ??
                "Import completed with some failures — check individual jobs below",
            );
            localStorage.removeItem(`${storageKey}:key`);
            localStorage.removeItem(`${storageKey}:intentId`);
            setClientKey(null);
            setIntentId(null);
          }
        } else {
          // PARTIAL without batch data (legacy intent): mark failed, retire key.
          setPhase("failed");
          setError(body.error ?? "Import completed with some failures");
          localStorage.removeItem(`${storageKey}:key`);
          localStorage.removeItem(`${storageKey}:intentId`);
          setClientKey(null);
          setIntentId(null);
        }
      } else if (body.status === "FAILED") {
        setPhase("failed");
        setError(body.error ?? "Import failed");
        // Terminal state: retire the key so a new import gets a fresh idempotency key.
        localStorage.removeItem(`${storageKey}:key`);
        localStorage.removeItem(`${storageKey}:intentId`);
        setClientKey(null);
        setIntentId(null);
      } else if (body.status === "JOBS_CREATED") {
        setPhase("importing");
        // Do NOT retire the key here: connector jobs were created but have not
        // finished importing into Shopify. The key must stay durable so a
        // refresh can resume ticking these exact jobs instead of starting a
        // new intent with duplicate connector jobs.
        if (Array.isArray(body.batches)) {
          const jobStubs: Job[] = body.batches
            .filter(
              (b: { connectorJobId: string | null }) =>
                b.connectorJobId != null,
            )
            .map(
              (b: { connectorJobId: string | null; itemCount?: number }) =>
                ({
                  id: b.connectorJobId,
                  status: "QUEUED",
                  processed: 0,
                  totalItems: b.itemCount ?? 0,
                  succeeded: 0,
                  failed: 0,
                  error: null,
                }) as Job,
            );
          setJobs(jobStubs);
          if (jobStubs.length > 0) {
            void driveJobs(jobStubs);
          } else {
            setPhase("done");
            setPreflightStale(true);
          }
        } else {
          void pollIntentStatus(id, generation);
        }
      }
    } catch {
      if (generation === intentPollGeneration.current) {
        intentPollTimer.current = setTimeout(
          () => void pollIntentStatus(id, generation),
          3000,
        );
      }
    }
  };

  const checkIngestionComplete = async (runId: string, generation: number) => {
    if (!runId) return;
    try {
      const response = await fetch(
        `/api/wordpress/migration/ingestion/runs?runId=${encodeURIComponent(
          runId,
        )}&projectName=${encodeURIComponent(
          projectName,
        )}&direction=wp_to_shopify&resource=${encodeURIComponent(resource.key)}`,
        {
          headers: { "x-projectName": projectName },
          cache: "no-store",
        },
      );
      if (!response.ok) return;
      const body = await response.json();
      if (generation !== intentPollGeneration.current) return;
      if (body.status === "COMPLETED") {
        setPhase("finalizing");
        await triggerFinalization(generation);
      } else if (body.status !== "FAILED" && body.status !== "CANCELLED") {
        if (generation === intentPollGeneration.current) {
          intentPollTimer.current = setTimeout(
            () => void pollIntentStatus("", generation),
            3000,
          );
        }
      } else {
        setPhase("failed");
        setError(`Ingestion run ended with status: ${body.status}`);
      }
    } catch {
      if (generation === intentPollGeneration.current) {
        intentPollTimer.current = setTimeout(
          () => void checkIngestionComplete(runId, generation),
          3000,
        );
      }
    }
  };

  const triggerFinalization = async (generation: number) => {
    if (!intentId) return;
    try {
      const response = await fetch(
        `/api/wordpress/migration/${resource.key}/import/${intentId}/finalize`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-projectName": projectName,
          },
          body: JSON.stringify({ confirmed: true }),
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (response.status === 409) {
          void pollIntentStatus(intentId, generation);
          return;
        }
        throw new Error(
          body?.message ?? `Finalize failed with HTTP ${response.status}`,
        );
      }
      const body = await response.json();
      if (generation !== intentPollGeneration.current) return;
      setPhase(body.status === "JOBS_CREATED" ? "importing" : "failed");
      // Do NOT retire the key here: JOBS_CREATED means connector jobs were
      // created but not yet finished. Keep the key durable so a refresh can
      // resume ticking these exact jobs instead of starting a new intent with
      // duplicate connector jobs.
      if (body.status === "JOBS_CREATED" && Array.isArray(body.batches)) {
        const jobStubs: Job[] = body.batches
          .filter(
            (b: { connectorJobId: string | null; itemCount?: number }) =>
              b.connectorJobId != null,
          )
          .map(
            (b: { connectorJobId: string | null; itemCount?: number }) =>
              ({
                id: b.connectorJobId,
                status: "QUEUED",
                processed: 0,
                totalItems: b.itemCount ?? 0,
                succeeded: 0,
                failed: 0,
                error: null,
              }) as Job,
          );
        setJobs(jobStubs);
        if (jobStubs.length > 0) {
          void driveJobs(jobStubs);
        } else {
          setPhase("done");
          setPreflightStale(true);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Finalization failed");
      setPhase("failed");
    }
  };

  const startImport = async () => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    if (intentPollTimer.current) clearTimeout(intentPollTimer.current);
    pollGeneration.current += 1;
    intentPollGeneration.current += 1;
    setError(null);
    setJobs([]);
    setPreflightStale(false);
    // Flip the first status pointer in the same tick as the click, so the card
    // reacts instantly instead of waiting for the batch request to return.
    setSubmitting(true);
    try {
      // Reuse the persisted idempotency key so retries and refreshes hit the
      // same intent instead of creating a duplicate. A genuinely new import
      // action (different selection) produces a new storage key and therefore
      // a new key.
      let key = clientKey;
      if (!key) {
        key = crypto.randomUUID();
        setClientKey(key);
        localStorage.setItem(`${storageKey}:key`, key);
      }

      const response = await fetch(
        `/api/wordpress/migration/${resource.key}/import`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-projectName": projectName,
            "Idempotency-Key": key,
          },
          body: JSON.stringify({
            itemIds: selectedIds,
            // Only posts need this, and the route refuses without it.
            ...(blogId ? { blogId } : {}),
          }),
        },
      );
      const body = await response.json();
      // A refused import carries the exact shortfall, so the card can tell the
      // merchant how many products to drop instead of only saying "failed".
      if (response.status === 402 && body.credits) {
        setCreditBlock({
          required: Number(body.credits.billable ?? 0),
          available: Number(body.credits.balance ?? 0),
          alreadyOwned: Number(body.credits.alreadyOwned ?? 0),
        });
      }
      if (!response.ok) throw new Error(body.message);
      // 202 async intent response: { intentId, runId, status, recovered }
      setIntentId(body.intentId);
      setPhase("ingesting");
      localStorage.setItem(`${storageKey}:intentId`, body.intentId);
      localStorage.setItem(`${storageKey}:key`, key);

      if (Array.isArray(body.warnings) && body.warnings.length)
        setError(String(body.warnings[0]));

      // Start the async lifecycle poller: ingestion → finalization → jobs.
      void pollIntentStatus(body.intentId, intentPollGeneration.current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setSubmitting(false);
    }
  };

  const total = jobs.reduce((sum, job) => sum + job.totalItems, 0);
  const processed = jobs.reduce((sum, job) => sum + job.processed, 0);
  const succeeded = jobs.reduce((sum, job) => sum + job.succeeded, 0);
  const updated = jobs.reduce((sum, job) => sum + (job.updated ?? 0), 0);
  const skipped = jobs.reduce((sum, job) => sum + (job.skipped ?? 0), 0);
  const verifying = jobs.reduce((sum, job) => sum + (job.verifying ?? 0), 0);
  const failed = jobs.reduce((sum, job) => sum + job.failed, 0);
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0;
  const running = jobs.some((job) => RUNNING_STATES.includes(job.status));
  const batchStarted = submitting || jobs.length > 0;
  const finished = !submitting && !running && jobs.length > 0;

  /**
   * Real per-product outcomes reported by the connector, including the images
   * Shopify actually accepted: a product that succeeded with a warning is a
   * partial write (for example an image Shopify refused to download), and it is
   * surfaced separately from a hard failure.
   */
  const allItems = jobs.flatMap((job) =>
    (job.items ?? []).map((item) => ({ ...item, jobId: job.id })),
  );
  const failedItems = allItems.filter((item) => item.status === "FAILED");
  const warnedItems = allItems.filter(
    (item) => item.status === "SUCCEEDED" && Boolean(item.error),
  );
  const stageIndex = (item: JobItem) =>
    resource.stages.indexOf(String(item.stage ?? ""));
  const reached = (stage: Stage) =>
    allItems.filter(
      (item) => stageIndex(item) >= resource.stages.indexOf(stage),
    ).length;
  const recordsDone = allItems.filter((item) => stageIndex(item) >= 0).length;
  const mediaDone = reached("MEDIA");
  const expectedImages = allItems.reduce(
    (sum, item) => sum + (item.imagesExpected ?? 0),
    0,
  );
  const attachedImages = allItems.reduce(
    (sum, item) => sum + (item.imagesAttached ?? 0),
    0,
  );
  // One pass over the checked records, indexed by id. `titleFor` and the image
  // target are both read per record, and scanning the catalog each time was
  // quadratic on a store with thousands of products.
  const checkedById = useMemo(
    () =>
      new Map(
        (preflight?.records ?? []).map((entry) => [entry.sourceId, entry]),
      ),
    [preflight],
  );
  // Images the source holds for the current selection. This is the denominator
  // for the "N/M images" progress readouts, which stay: they show what Shopify
  // actually accepted once an import runs.
  const sourceImages = selectedIds.reduce(
    (sum, id) => sum + (checkedById.get(id)?.imageCount ?? 0),
    0,
  );
  const imageTarget = expectedImages > 0 ? expectedImages : sourceImages;
  // Built once so the visible line and its tooltip can never disagree.
  const countsText = [
    `${succeeded} created`,
    `${updated} existing`,
    `${skipped} unchanged`,
    `${failed} failed`,
    imageTarget > 0 ? `${attachedImages}/${imageTarget} images` : null,
    verifying > 0 ? `${verifying} processing` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const titleFor = (sourceId: string) =>
    checkedById.get(sourceId)?.title || `${resource.label} ${sourceId}`;

  if (!enabled)
    return (
      <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
        Connect Shopify before configuring direct {resource.labelPlural} import.
      </div>
    );
  const submitFailed = Boolean(error) && jobs.length === 0;
  const stepPrepare: StepState = submitting
    ? "active"
    : jobs.length > 0
      ? "done"
      : submitFailed
        ? "failed"
        : "pending";
  const stepQueue: StepState =
    jobs.length === 0
      ? "pending"
      : processed > 0 || recordsDone > 0 || finished || ticking
        ? "done"
        : "active";
  // While a tick is outstanding the connector is writing the next records.
  // Reporting "pending" until the response lands is what made the card look
  // stuck and then jump straight to the end.
  const stepCreate: StepState =
    !batchStarted || (recordsDone === 0 && !ticking)
      ? "pending"
      : recordsDone < total
        ? "active"
        : "done";
  const stepMedia: StepState =
    !batchStarted || mediaDone === 0
      ? "pending"
      : mediaDone < total && !finished
        ? "active"
        : failed === 0
          ? "done"
          : succeeded + updated + skipped > 0
            ? "warning"
            : "failed";
  const stepFinish: StepState = !finished
    ? "pending"
    : failed === 0
      ? "done"
      : succeeded + updated + skipped > 0
        ? "warning"
        : "failed";
  const finishLabel = !finished
    ? "Import finished"
    : failed > 0
      ? succeeded + updated + skipped > 0
        ? "Finished with issues"
        : "Import failed"
      : "Import complete";
  const firstWarning = warnedItems[0];
  // A tick uploads the images of the products it is working on, so during a
  // request the "attaching" row is the truthful description of what is running.
  const workingLabel = submitting
    ? `Queueing your ${resource.labelPlural}…`
    : verifying > 0
      ? `Waiting on Shopify to process ${verifying} image${verifying === 1 ? "" : "s"}…`
      : ticking && recordsDone >= total
        ? "Verifying images on Shopify…"
        : ticking
          ? `Writing ${resource.labelPlural} ${Math.min(recordsDone + 1, total)} of ${total}…`
          : "Queued";
  const checking = busy || preflightBusy;
  const shopifyReady = preflight?.shopify?.ready ?? true;
  const shopifyReasons = preflight?.shopify?.reasons ?? [];
  const creditsNeeded = preflight?.credits?.billable ?? 0;
  const creditsAlreadyOwned = preflight?.credits?.alreadyOwned ?? 0;
  const creditsBalance = preflight?.credits?.balance ?? 0;
  const creditShortfall = Math.max(0, creditsNeeded - creditsBalance);
  const creditsAffordable = preflight?.credits?.affordable ?? true;
  const creditsBlocked = creditsNeeded > 0 && !creditsAffordable;

  const canImport = Boolean(
    preflight &&
    shopifyReady &&
    selectedIds.length > 0 &&
    !(resource.requiresBlog && !blogId) &&
    !checking &&
    !submitting &&
    !running &&
    creditsAffordable,
  );

  return (
    <section className="min-w-0">
      <h2 className="text-sm font-semibold">
        Direct Shopify {resource.labelPlural} import
      </h2>
      <p className="text-xs text-muted-foreground">{resource.blurb}</p>
      {error && <p className="mt-1.5 text-[11px] text-red-600">{error}</p>}
      {phase === "ingesting" && intentStatus && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {intentStatus === "COMPLETED"
            ? "Ingestion complete — creating jobs…"
            : "Ingesting from WordPress…"}
        </p>
      )}
      {phase === "finalizing" && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Creating connector jobs…
        </p>
      )}
      {phase === "importing" && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Writing to Shopify…
        </p>
      )}
      {phase === "done" && (
        <p className="mt-1.5 text-[11px] text-emerald-600">Import complete</p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {resource.requiresBlog && (
          <select
            value={blogId}
            disabled={checking || blogs.length === 0}
            onChange={(event) => setBlogId(event.target.value)}
            className="h-8 min-w-56 rounded-md border bg-background px-2.5 text-xs disabled:opacity-60"
          >
            <option value="">
              {blogs.length === 0 ? "Loading blogs…" : "Select a blog"}
            </option>
            {blogs.map((blog) => (
              <option key={blog.id} value={blog.id}>
                {blog.title}
              </option>
            ))}
          </select>
        )}
        {redirectCapable && (
          <label className="flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={createRedirects}
              disabled={checking || submitting || running}
              onChange={(event) => {
                const value = event.target.checked;
                setCreateRedirects(value);
                void saveCreateRedirects(value);
              }}
              className="h-3.5 w-3.5 accent-emerald-600"
            />
            <ToolTip
              content={
                <div className="space-y-2">
                  <p>
                    Creates a URL redirect on your Shopify store for each
                    imported page or post.
                  </p>
                  <p>
                    Example: if the old WordPress page was{" "}
                    <span className="font-mono">oldsite.com/about</span>,
                    Shopify creates:
                  </p>
                  <p className="font-mono">
                    yourstore.com/about → yourstore.com/pages/about
                  </p>
                  <p>
                    This does not redirect{" "}
                    <span className="font-mono">oldsite.com</span> by itself. To
                    redirect visitors on the old domain, connect that domain to
                    your Shopify store first.
                  </p>
                </div>
              }
              trigger={<span>Redirect old URLs</span>}
              side="bottom"
              width="340px"
            />
          </label>
        )}
        {preflightBusy ? (
          <Button size="sm" disabled>
            <LoaderIcon className="mr-2 h-3.5 w-3.5 animate-spin" />
            Checking preflight…
          </Button>
        ) : !preflight || preflightStale ? (
          <Button
            size="sm"
            onClick={() => void loadPreflight()}
            disabled={checking || submitting || running}
          >
            <PlayIcon className="mr-2 h-3.5 w-3.5" />
            Check preflight
          </Button>
        ) : submitting || running ? (
          <Button size="sm" disabled>
            <LoaderIcon className="mr-2 h-3.5 w-3.5 animate-spin" />
            <AnimatedLoadingText
              text={`Importing ${resource.labelPlural}`}
              loading={submitting || running}
            />
          </Button>
        ) : creditsBlocked ? (
          <Button
            size="sm"
            onClick={() => setCreditModalOpen(true)}
            disabled={checking || submitting || running}
          >
            <PlusIcon className="mr-2 h-3.5 w-3.5" />
            Buy {creditShortfall} credits
          </Button>
        ) : canImport ? (
          <Button
            size="sm"
            onClick={() => void startImport()}
            disabled={checking || submitting || running}
          >
            {submitting ? (
              <LoaderIcon className="mr-2 h-3.5 w-3.5 animate-spin" />
            ) : (
              <PlayIcon className="mr-2 h-3.5 w-3.5" />
            )}
            Import {selectedIds.length} {resource.labelPlural}
          </Button>
        ) : (
          <Button
            size="sm"
            onClick={() => void loadPreflight()}
            disabled={checking || submitting || running}
          >
            <RefreshCwIcon className="mr-2 h-3.5 w-3.5" />
            Re-check preflight
          </Button>
        )}
      </div>

      {/* {checking && (
        <span
          aria-live="polite"
          className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
        >
          <LoaderIcon className="h-3 w-3 animate-spin" />
          Checking {resource.labelPlural}…
        </span>
      )} */}

      {creditBlock && (
        <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          <p className="font-medium">
            Needs {creditBlock.required}, you have {creditBlock.available}.
          </p>
          <p className="mt-1">
            {creditBlock.required > creditBlock.available
              ? `Deselect ${creditBlock.required - creditBlock.available} or add credits.`
              : "Enough credits — try again."}
          </p>
          {creditBlock.alreadyOwned > 0 && (
            <p className="mt-1 text-amber-800/80">
              {creditBlock.alreadyOwned} already migrated earlier — free.
            </p>
          )}
        </div>
      )}

      {preflight && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
          <span>{preflight.counts.valid} ready</span>
          <span>{preflight.counts.invalid} blocked</span>
          <span>{selectedIds.length} selected</span>
          {creditsNeeded > 0 && (
            <span
              className={
                creditsAffordable ? "text-emerald-600" : "text-amber-600"
              }
            >
              {creditShortfall} credits needed
              {creditsAlreadyOwned > 0 && (
                <span className="text-muted-foreground/60">
                  {" "}
                  ({creditsAlreadyOwned} free)
                </span>
              )}
            </span>
          )}
          {preflight.shopify && (
            <span
              className={
                preflight.shopify.ready ? "text-emerald-600" : "text-amber-600"
              }
              title={shopifyReasons.join("; ")}
            >
              {preflight.shopify.ready
                ? "Shopify ready"
                : `Shopify not ready: ${shopifyReasons[0] ?? "check connection"}`}
            </span>
          )}
        </div>
      )}

      {preflight && preflight.records.some((r) => r.issues?.length) && (
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-xs font-medium text-amber-900 mb-1">
            Inventory warnings
          </p>
          <ul className="text-xs space-y-1 text-amber-800">
            {preflight.records
              .filter((r) => r.issues?.length)
              .flatMap((r) =>
                r.issues!.map((issue) => (
                  <li key={`${r.sourceId}-${issue.code}`}>
                    <strong>
                      {r.title} ({r.sourceId}):
                    </strong>{" "}
                    {issue.message}
                  </li>
                )),
              )}
          </ul>
        </div>
      )}

      {batchStarted && (
        <div
          aria-live="polite"
          className="mt-2 min-w-0 rounded-md border p-2.5"
        >
          <ul className="flex flex-wrap items-center gap-1">
            <Step
              state={stepPrepare}
              label={`Preparing your ${resource.labelPlural} batch`}
              meta={`${selectedIds.length} selected`}
            />
            <Step
              state={stepQueue}
              label="Batch accepted"
              meta={stepQueue === "active" ? "starting" : undefined}
            />
            {/* The write row is named from the resource's own stage, so a page
                import does not claim to be "creating products". The media row
                only appears for resources that carry images. */}
            <Step
              state={stepCreate}
              label={`Writing ${resource.labelPlural}`}
              meta={total > 0 ? `${recordsDone}/${total}` : undefined}
            />
            {resource.tracksImages && (
              <Step
                state={stepMedia}
                label="Attaching media"
                meta={
                  imageTarget > 0
                    ? `${attachedImages}/${imageTarget}`
                    : total > 0
                      ? `${mediaDone}/${total}`
                      : undefined
                }
              />
            )}
            <Step
              state={stepFinish}
              label={finishLabel}
              meta={
                finished && total > 0
                  ? `${succeeded + updated + skipped}/${total}`
                  : undefined
              }
            />
          </ul>
          <div className="mt-2 space-y-1">
            <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                  failed > 0 ? "bg-amber-500" : "bg-primary"
                }`}
                style={{ width: `${finished ? 100 : percent}%` }}
              />
            </div>
            {/* Each readout owns its own line and truncates, so a long status can
                never widen the card or spill out of it. */}
            <div className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground">
              {(submitting || ticking) && (
                <span className="flex min-w-0 items-center gap-1">
                  <LoaderIcon className="h-3 w-3 shrink-0 animate-spin" />
                  <span className="truncate">{workingLabel}</span>
                </span>
              )}
              {(finished || processed > 0) && (
                <span className="min-w-0 truncate" title={countsText}>
                  {countsText}
                </span>
              )}
            </div>
          </div>
          {failedItems.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-red-600">
              {failedItems.slice(0, 3).map((item) => (
                <li
                  key={`${item.jobId}-${item.externalId}`}
                  className="truncate"
                  title={`${titleFor(item.externalId)}: ${item.error ?? "Import failed"}`}
                >
                  {titleFor(item.externalId)}: {item.error ?? "Import failed"}
                </li>
              ))}
              {failedItems.length > 3 && (
                <li className="text-muted-foreground">
                  +{failedItems.length - 3} more failed
                </li>
              )}
            </ul>
          )}
          {firstWarning && (
            <p className="mt-1.5 truncate text-[11px] text-amber-700">
              {warnedItems.length} {resource.labelPlural} created with warnings
              — {titleFor(firstWarning.externalId)}: {firstWarning.error}
            </p>
          )}
        </div>
      )}

      <CreditPurchaseModal
        open={creditModalOpen}
        onOpenChange={setCreditModalOpen}
        requiredCredits={creditShortfall}
        purchaseMode="export"
        onPaymentCancelled={handleCreditPurchaseCancelled}
        onPaymentSuccess={handleCreditPurchaseSuccess}
      />
    </section>
  );
}
