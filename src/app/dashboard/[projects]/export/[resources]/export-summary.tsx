import { LifeBuoyIcon, Loader2Icon } from "lucide-react";
import type { ReactNode } from "react";
import { ItemPreview } from "@/components";
import {
  type PipelineState,
  ctaLabel,
  outputFormatLabel,
} from "./export-config";
import type { ResourceKey } from "@/lib/sharedResources";

/** Sidebar: export summary, generate CTA, reassurance copy, record preview. */
export function ExportSummary({
  pipeline,
  creditExport,
  ctaDisabled,
  onCreditExport,
  selectedCount,
  snapshotError,
  previewItem,
  previewRowNumber,
  resourceKey,
  requiredCredits,
  availableCredits,
  shortfallCredits,
  ownedCount,
  ownershipLoading,
  directImport,
  directImportActive,
  importMode,
  onImportModeChange,
  direction,
  onReportIssue,
}: {
  pipeline: PipelineState;
  creditExport: PipelineState;
  ctaDisabled: boolean;
  onCreditExport: () => void;
  selectedCount: number;
  snapshotError: string | null;
  previewItem: any | null;
  previewRowNumber: number | null;
  resourceKey: ResourceKey;
  requiredCredits: number;
  availableCredits: number;
  shortfallCredits: number;
  ownedCount: number;
  ownershipLoading: boolean;
  directImport?: ReactNode;
  /** Whether the direct-import tab is selected. The panel stays mounted either way. */
  directImportActive?: boolean;
  importMode?: "csv" | "direct";
  onImportModeChange?: (mode: "csv" | "direct") => void;
  /** Export direction — used for direction-aware copy (WP vs Shopify). */
  direction: "shopify_to_wp" | "wp_to_shopify";
  /** Opens the support request form, with the current export attached. */
  onReportIssue?: () => void;
}) {
  const creditExportBusyLabel =
    creditExport.phase === "processing" ? "Preparing your export…" : null;

  return (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-5">
      <div className="flex flex-col rounded-sm border border-primary/10 bg-background shadow-sm">
        <div className="border-b border-primary/10 px-5 py-4">
          <h3 className="text-sm font-semibold text-primary/90">
            {directImportActive ? "Direct Shopify import" : "Export summary"}
          </h3>
          <p className="mt-0.5 text-xs text-primary/45">
            {directImportActive
              ? "Review and import products directly into Shopify"
              : `Review your records before generating ${outputFormatLabel(direction).toLowerCase()}`}
          </p>
          {importMode !== undefined && onImportModeChange && (
            <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-primary/[0.04] p-1">
              <button
                type="button"
                onClick={() => onImportModeChange("csv")}
                className={`rounded-md px-2 py-2 text-xs font-semibold transition-colors ${importMode === "csv" ? "bg-background text-primary shadow-sm" : "text-primary/55 hover:text-primary"}`}
              >
                CSV import
              </button>
              <button
                type="button"
                onClick={() => onImportModeChange("direct")}
                className={`rounded-md px-2 py-2 text-xs font-semibold transition-colors ${importMode === "direct" ? "bg-background text-primary shadow-sm" : "text-primary/55 hover:text-primary"}`}
              >
                Direct import
              </button>
            </div>
          )}
        </div>

        {/* Both panels are always rendered and only one is visible.
            The direct-import panel must stay mounted while the CSV tab is
            showing, otherwise switching tabs throws away its locations, saved
            location and product check. `hidden` (display: none) also keeps an
            inactive panel out of the tab order and the accessibility tree.
            When direct import is unavailable this renders an empty hidden div,
            and the CSV panel below stays visible — `directImportActive` is only
            ever true when the panel exists. */}
        <div
          className={directImportActive ? "px-5 py-4" : "hidden"}
          aria-hidden={!directImportActive}
        >
          {directImport}
        </div>
        <div
          className={directImportActive ? "hidden" : undefined}
          aria-hidden={directImportActive || undefined}
        >
          <div className="flex flex-col gap-4 px-5 py-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-primary/55">Records selected</span>
              <span className="font-semibold text-primary/90">
                {selectedCount.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center justify-between text-sm">
              <span className="text-primary/55">Your credits</span>
              <span className="font-semibold text-primary/90">
                {ownershipLoading
                  ? "Checking…"
                  : availableCredits.toLocaleString()}
              </span>
            </div>

            {ownedCount > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-primary/55">Already exported</span>
                <span className="font-semibold text-primary/90">
                  {ownedCount.toLocaleString()}
                </span>
              </div>
            )}

            <div className="border-t border-dashed border-primary/20 pt-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-primary/55">Credits needed</span>
                <span className="font-semibold text-primary/90">
                  {ownershipLoading
                    ? "Checking…"
                    : requiredCredits === 0
                      ? "None"
                      : shortfallCredits > 0
                        ? shortfallCredits.toLocaleString()
                        : "Covered"}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-primary/10 px-5 py-4">
            {/* Credit-based Export Button */}
            {(requiredCredits > 0 ||
              (selectedCount > 0 && !ownershipLoading)) && (
              <button
                onClick={onCreditExport}
                disabled={ctaDisabled}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {creditExportBusyLabel ? (
                  <>
                    <Loader2Icon size={16} className="animate-spin" />
                    {creditExportBusyLabel}
                  </>
                ) : requiredCredits > 0 ? (
                  shortfallCredits > 0 ? (
                    `Buy ${shortfallCredits} credits`
                  ) : (
                    `Use ${requiredCredits} credits`
                  )
                ) : (
                  ctaLabel(direction, selectedCount)
                )}
              </button>
            )}
          </div>

          {snapshotError && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
              {snapshotError}
            </div>
          )}

          {pipeline.phase === "error" && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {pipeline.error}
              {pipeline.affectedProducts && pipeline.totalAffected && (
                <div className="mt-2">
                  <p className="text-xs font-medium text-red-700">
                    {pipeline.totalAffected} product(s) need attention:
                  </p>
                  <ul className="mt-1 text-xs text-red-700 space-y-0.5">
                    {pipeline.affectedProducts.map((p) => (
                      <li key={p.sourceId}>
                        {p.title} ({p.sourceId})
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-red-600">
                    Correct the stock quantity in WooCommerce and retry.
                  </p>
                </div>
              )}
              {onReportIssue && (
                <button
                  type="button"
                  onClick={onReportIssue}
                  className="mt-1.5 block font-medium underline underline-offset-2"
                >
                  Report this issue
                </button>
              )}
            </div>
          )}

          {creditExport.phase === "error" && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600">
              {creditExport.error}
              {onReportIssue && (
                <button
                  type="button"
                  onClick={onReportIssue}
                  className="mt-1.5 block font-medium underline underline-offset-2"
                >
                  Report this issue
                </button>
              )}
            </div>
          )}
        </div>

        {onReportIssue && (
          <div className="border-t border-primary/10 px-5 py-3">
            <button
              type="button"
              onClick={onReportIssue}
              className="inline-flex items-center gap-1.5 text-xs text-primary/50 transition-colors hover:text-primary/80"
            >
              <LifeBuoyIcon className="h-3.5 w-3.5" />
              Report an issue or ask a question
            </button>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-sm border border-primary/10 bg-background shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-primary/10 px-5 py-4">
          <h3 className="text-sm font-semibold text-primary/90">
            Record preview
          </h3>

          {previewRowNumber !== null && (
            <span className="text-[11px] tabular-nums text-primary/40">
              Row {previewRowNumber.toLocaleString()}
            </span>
          )}
        </div>

        <ItemPreview item={previewItem} resource={resourceKey} />
      </div>
    </aside>
  );
}
