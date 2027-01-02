import { useState } from "react";
import {
  IDLE_PIPELINE,
  recordId,
  type ExportDirection,
  type PipelineState,
  type SnapshotMeta,
} from "./export-config";

export type UseCreditExportArgs = {
  activeProject: string | null;
  resourceKey: string;
  resourceParam: string;
  direction: ExportDirection;
  snapshot: SnapshotMeta | null;
  records: any[];
  selected: Set<number>;
  includeAll: boolean;
  allRecordIds: string[] | null;
  search: string;
  requiredCredits: number;
};

export function useCreditExport({
  activeProject,
  resourceKey,
  resourceParam,
  direction,
  snapshot,
  records,
  selected,
  includeAll,
  allRecordIds,
  search,
  requiredCredits,
}: UseCreditExportArgs) {
  const [pipeline, setPipeline] = useState<PipelineState>(IDLE_PIPELINE);
  const [busy, setBusy] = useState(false);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);

  const selectedIds =
    includeAll && allRecordIds
      ? allRecordIds
      : records
          .filter((_, i) => selected.has(i))
          .map((record) => recordId(record))
          .filter(Boolean);

  const running =
    pipeline.phase === "processing" || pipeline.phase === "downloading";

  const run = async (paymentTransactionId?: string) => {
    if (!activeProject || !resourceKey) return;
    const exportIds = selectedIds;
    if (exportIds.length === 0) return;

    const snapshotId = snapshot?.id ?? null;
    const exportingEntireSnapshot = includeAll && search.trim().length === 0;

    setBusy(true);
    setPipeline({
      phase: "processing",
      uploaded: 0,
      totalBatches: 1, // Will be updated after job creation
      processed: 0,
      error: null,
      affectedProducts: null,
      totalAffected: null,
      jobId: null,
    });

    try {
      // Create paid export job
      const createRes = await fetch("/api/export-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: activeProject,
          direction,
          resource: resourceParam,
          resourceLabel: resourceKey,
          snapshotId,
          selection: exportingEntireSnapshot
            ? { mode: "all" }
            : { mode: "ids", ids: exportIds },
          requiredCredits,
          paymentTransactionId,
        }),
      });

      if (!createRes.ok) {
        const err = await createRes.json().catch(() => null);
        const errorMessage =
          err?.message ??
          "We couldn’t start your export. Please try again in a moment.";

        // Check if it's an insufficient credits error
        if (errorMessage.includes("Insufficient credits")) {
          setShowPurchaseModal(true);
          // Don't throw the error, just show the modal
          return;
        }

        throw new Error(errorMessage);
      }

      const created = await createRes.json();
      const jobId = created.id as string;

      setPipeline((prev) => ({
        ...prev,
        jobId,
        totalBatches: created.totalBatches || prev.totalBatches,
      }));

      // Process the job
      setPipeline((prev) => ({ ...prev, phase: "processing", processed: 0 }));

      const CONCURRENCY = 3;

      for (;;) {
        // Fire CONCURRENCY concurrent batch-processing requests.
        // claimNextBatch is atomic (UPDATE ... WHERE processed = FALSE),
        // so each request claims a distinct batch. No double-processing.
        const promises = Array.from({ length: CONCURRENCY }, () =>
          fetch(`/api/export-jobs/${jobId}/process`, {
            method: "POST",
          }),
        );

        const results = await Promise.all(promises);

        let allDone = true;
        let anyError = false;
        let maxProcessed = 0;
        let maxTotalBatches = 0;

        for (const res of results) {
          if (!res.ok && res.status !== 202) {
            anyError = true;
            break;
          }

          const state = await res.json().catch(() => null);
          if (!state) {
            anyError = true;
            break;
          }

          if (state.processed && state.processed > maxProcessed) {
            maxProcessed = state.processed;
          }
          if (state.total && state.total > maxTotalBatches) {
            maxTotalBatches = state.total;
          }

          if (res.status === 202 || state.queued) {
            allDone = false; // Still queued
          } else if (!state.done) {
            allDone = false; // More batches remain to be processed
          }
          // state.done === true means this request's batch is complete
        }

        if (anyError) {
          // Collect structured validation info from any failed response
          let affectedProducts: Array<{ sourceId: string; title: string; message: string }> | null = null;
          let totalAffected: number | null = null;
          let errorMessage = "We couldn’t complete your export. Please try again.";
          for (const res of results) {
            if (!res.ok && res.status !== 202) {
              const state = await res.json().catch(() => null);
              if (state?.affectedProducts) {
                affectedProducts = state.affectedProducts;
                totalAffected = state.totalAffected;
              }
              if (state?.message) errorMessage = state.message;
            }
          }
          const error = new Error(errorMessage);
          (error as any).affectedProducts = affectedProducts;
          (error as any).totalAffected = totalAffected;
          throw error;
        }

        setPipeline((prev) => ({
          ...prev,
          processed: maxProcessed,
          totalBatches: maxTotalBatches || prev.totalBatches,
        }));

        if (allDone) break;

        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      // Download the results
      setPipeline((prev) => ({ ...prev, phase: "downloading" }));

      // Download the export file
      const downloadRes = await fetch(`/api/export-jobs/${jobId}/download`);
      if (!downloadRes.ok) {
        throw new Error("Failed to download export file");
      }

      const blob = await downloadRes.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      // Use the filename from the server's Content-Disposition header so the
      // correct extension (.csv for single-part exports) is preserved.
      const serverFileName =
        downloadRes.headers
          .get("content-disposition")
          ?.match(/filename="([^"]+)"/)?.[1] ?? "export.csv";
      a.download = serverFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);

      // The job id is kept after a successful run too: a merchant often only
      // realises something is wrong after the file has downloaded, and the
      // support request needs the id of the run that produced it.
      setPipeline({ ...IDLE_PIPELINE, jobId });
    } catch (error: any) {
      setPipeline((prev) => ({
        ...prev,
        phase: "error",
        error: error?.message ?? "Export pipeline failed",
        affectedProducts: error?.affectedProducts ?? null,
        totalAffected: error?.totalAffected ?? null,
      }));
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    setBusy(false);
    // The pipeline is reset, but the id of the last run is kept: a cancelled
    // purchase must not take away the export a support request would name.
    setPipeline((prev) => ({ ...IDLE_PIPELINE, jobId: prev.jobId }));
  };

  return {
    pipeline,
    busy,
    running,
    selectedIds,
    run,
    cancel,
    showPurchaseModal,
    setShowPurchaseModal,
    requiredCredits,
  };
}

export type CreditExport = ReturnType<typeof useCreditExport>;
