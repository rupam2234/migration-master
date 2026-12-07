"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckIcon,
  CircleDashedIcon,
  LoaderIcon,
  PlayIcon,
  SaveIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImportResourceConfig } from "@/lib/import-resources";

type Location = { id: string; name: string };

/** One checked record, as trimmed by the preflight route for the browser. */
type CheckedRecord = {
  sourceId: string;
  title: string;
  imageCount: number;
  valid: boolean;
};
type Preflight = {
  counts: { valid: number; invalid: number; warnings: number };
  records: CheckedRecord[];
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
}) {
  const [locations, setLocations] = useState<Location[]>([]);
  const [locationId, setLocationId] = useState("");
  const [locationSaved, setLocationSaved] = useState(false);
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [preflightBusy, setPreflightBusy] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // True while a tick request is outstanding. A tick is a real unit of work, so
  // the card has to show that it is waiting rather than looking idle.
  const [ticking, setTicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locationsLoading, setLocationsLoading] = useState(false);
  // Set when the import was refused for credits, so the card can explain how to
  // get under the limit instead of only reporting that it failed.
  const [creditBlock, setCreditBlock] = useState<{
    required: number;
    available: number;
    alreadyOwned: number;
  } | null>(null);
  // Target blog, required only for posts. There is no safe default, so an
  // article import cannot start until the merchant picks one.
  const [blogId, setBlogId] = useState("");
  const [blogs, setBlogs] = useState<{ id: string; title: string }[]>([]);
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

    setPreflightBusy(true);
    const request = (async () => {
      try {
        const response = await fetch(
          `/api/wordpress/migration/${resource.key}/preflight`,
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
  }, [preflightKey, projectName, resource.key, resource.labelPlural]);

  useEffect(() => {
    if (!enabled) return;
    setPreflight(null);
    setCreditBlock(null);
    setError(null);

    // Posts have no safe default blog, so the list is fetched and the merchant
    // chooses. A single-blog store is pre-selected, since there is only one
    // sensible answer.
    if (resource.requiresBlog) {
      fetch("/api/wordpress/migration/shopify/blogs", {
        headers: { "x-projectName": projectName },
      })
        .then((response) =>
          response.json().then((body) => {
            if (!response.ok) throw new Error(body.message);
            setBlogs(body.blogs ?? []);
            if ((body.blogs ?? []).length === 1) setBlogId(body.blogs[0].id);
          }),
        )
        .catch((err) =>
          setError(err instanceof Error ? err.message : "Unable to load blogs"),
        );
    }

    // Only products carry stock, so only they need an inventory location. Every
    // other resource would otherwise be blocked on a picker that does not apply
    // to it — and would trigger a connector call on every page load for nothing.
    if (!resource.requiresLocation) {
      setLocations([]);
      setLocationId("");
      setLocationSaved(true);
      void loadPreflight();
      return;
    }

    setLocationsLoading(true);
    setLocationSaved(false);
    fetch("/api/wordpress/migration/shopify/locations", {
      headers: { "x-projectName": projectName },
    })
      .then((response) =>
        response.json().then((body) => {
          if (!response.ok) throw new Error(body.message);
          setLocations(body.locations ?? []);
          setLocationId(body.selectedLocationId ?? "");
          setLocationSaved(Boolean(body.selectedLocationId));
          // A location was already saved in an earlier visit: restore the
          // completed check instead of making the merchant re-run it.
          if (body.selectedLocationId) void loadPreflight();
        }),
      )
      .catch((err) =>
        setError(
          err instanceof Error ? err.message : "Unable to load locations",
        ),
      )
      .finally(() => setLocationsLoading(false));
  }, [
    enabled,
    projectName,
    resource.requiresLocation,
    resource.requiresBlog,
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

  const saveLocation = async () => {
    if (!locationId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/wordpress/migration/shopify/locations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-projectName": projectName,
          },
          body: JSON.stringify({ locationId }),
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
      setLocationSaved(true);
      // Saving a location only decides where stock is counted, so the existing
      // check still describes the catalog. The cached read is reused instead of
      // forcing a re-crawl, which is what made the button sit on a spinner for
      // as long as it took to walk the whole store. A check that is missing
      // still runs, so the button is never left with nothing to import.
      if (!preflight) await loadPreflight();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save location");
    } finally {
      setBusy(false);
    }
  };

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
      const next = await Promise.all(
        active.map(async (job) => {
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
              return {
                job,
                failure:
                  body?.message ?? `Tick failed with HTTP ${response.status}`,
              };
            }
            return {
              job: ((await response.json()).job ?? job) as Job,
              failure: null,
            };
          } catch (error) {
            // Keep driving the other jobs: one unreachable batch must not strand
            // the rest of the import.
            return {
              job,
              failure:
                error instanceof Error ? error.message : "Tick request failed",
            };
          }
        }),
      );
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
        // The batch settled: the "ready / blocked" summary no longer describes
        // the catalog the merchant just pushed to Shopify, so refresh it against
        // the source instead of leaving the pre-import numbers on screen.
        // The cached read is enough here — this is a UI refresh, not the
        // merchant asking for fresh validation.
        void loadPreflight();
      }
    } catch {
      setTicking(false);
      if (generation === pollGeneration.current)
        setError("Unable to refresh import status. Retrying shortly.");
    }
  };

  const startImport = async () => {
    if (pollTimer.current) clearTimeout(pollTimer.current);
    pollGeneration.current += 1;
    setError(null);
    setJobs([]);
    // Flip the first status pointer in the same tick as the click, so the card
    // reacts instantly instead of waiting for the batch request to return.
    setSubmitting(true);
    try {
      const response = await fetch(
        `/api/wordpress/migration/${resource.key}/import`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-projectName": projectName,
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
      const created = (body.jobs ?? []) as Job[];
      setJobs(created);
      if (Array.isArray(body.warnings) && body.warnings.length)
        setError(String(body.warnings[0]));
      if (created.some((job) => RUNNING_STATES.includes(job.status))) {
        void driveJobs(created);
      } else {
        // Every product settled inside the submit request, so the "ready /
        // blocked" numbers on screen no longer describe the Shopify catalog.
        // The cached read is enough: an import writes to Shopify, it does not
        // change WooCommerce, and forcing a refresh here re-crawled the entire
        // store on every run.
        void loadPreflight();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setSubmitting(false);
    }
  };

  const running = jobs.some((job) => RUNNING_STATES.includes(job.status));
  const total = jobs.reduce((sum, job) => sum + job.totalItems, 0);
  const processed = jobs.reduce((sum, job) => sum + job.processed, 0);
  const succeeded = jobs.reduce((sum, job) => sum + job.succeeded, 0);
  const updated = jobs.reduce((sum, job) => sum + (job.updated ?? 0), 0);
  const skipped = jobs.reduce((sum, job) => sum + (job.skipped ?? 0), 0);
  const verifying = jobs.reduce((sum, job) => sum + (job.verifying ?? 0), 0);
  const failed = jobs.reduce((sum, job) => sum + job.failed, 0);
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0;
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
  const actionLabel = submitting
    ? "Starting import..."
    : locationsLoading
      ? "Loading locations..."
      : busy
        ? "Saving location..."
        : preflightBusy
          ? preflight
            ? `Re-checking ${resource.labelPlural}...`
            : `Checking ${resource.labelPlural}...`
          : preflight
            ? resource.requiresLocation && !locationSaved
              ? "Save the location to continue"
              : `Import ready ${resource.labelPlural}`
            : `Save & check ${resource.labelPlural}`;

  return (
    <section className="min-w-0">
      <h2 className="text-sm font-semibold">
        Direct Shopify {resource.labelPlural} import
      </h2>
      <p className="text-xs text-muted-foreground">{resource.blurb}</p>
      {error && <p className="mt-1.5 text-[11px] text-red-600">{error}</p>}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {resource.requiresLocation && (
          <select
            value={locationId}
            disabled={locationsLoading || checking}
            onChange={(event) => {
              setLocationId(event.target.value);
              setLocationSaved(false);
              setCreditBlock(null);
              setError(null);
              preflightGeneration.current += 1;
              setPreflightBusy(false);
              setPreflight(null);
            }}
            className="h-8 min-w-64 rounded-md border bg-background px-2.5 text-xs disabled:opacity-60"
          >
            <option value="">
              {locationsLoading ? "Loading locations…" : "Select a location"}
            </option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        )}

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
        <Button
          size="sm"
          onClick={() => void (preflight ? startImport() : saveLocation())}
          disabled={
            checking ||
            submitting ||
            running ||
            locationsLoading ||
            // Only products are gated on a location; every other resource has
            // nothing to pick before it can start.
            (resource.requiresLocation && !locationId) ||
            // Posts have no safe default blog, so the import cannot start until
            // one is chosen.
            (resource.requiresBlog && !blogId) ||
            (preflight ? !locationSaved || selectedIds.length === 0 : false)
          }
        >
          {checking || submitting ? (
            <LoaderIcon className="mr-2 h-3.5 w-3.5 animate-spin" />
          ) : preflight ? (
            <PlayIcon className="mr-2 h-3.5 w-3.5" />
          ) : (
            <SaveIcon className="mr-2 h-3.5 w-3.5" />
          )}
          {actionLabel}
        </Button>
      </div>

      {checking && (
        <span
          aria-live="polite"
          className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
        >
          <LoaderIcon className="h-3 w-3 animate-spin" />
          Checking {resource.labelPlural}…
        </span>
      )}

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
    </section>
  );
}
