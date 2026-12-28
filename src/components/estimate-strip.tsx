import { RefreshCwIcon } from "lucide-react";
import { ToolTip } from "@/components";

/**
 * Minimalist store-wide migration estimate pill.
 *
 * Replaces the old full-width strip: the headline number stays readable at a
 * glance while the pricing explanation (credits, free image allowance) lives
 * behind the tooltip so the row never grows tall.
 */
export function EstimateStrip({
  totalCredits,
  loading,
  refreshing,
  stale,
  partial,
  onRefresh,
}: {
  totalCredits: number | null;
  /** No snapshot on screen yet (cards are skeletoning). */
  loading: boolean;
  /** The server is still counting the store in the background. */
  refreshing: boolean;
  stale: boolean;
  /** At least one resource could not be counted up front. */
  partial: boolean;
  onRefresh: () => void;
}) {
  const busy = loading || refreshing;

  const tooltipContent = partial ? (
    <span>
      Some resources can&apos;t be counted up front (images are confirmed when
      you pick them) — the exact total is confirmed before payment.
    </span>
  ) : (
    <span>
      1 credit = 1 item. Image migration is free for up to 3,000 images; extra
      images are charged per image.
    </span>
  );

  return (
    <div className="inline-flex items-center gap-2 rounded-lg border border-primary/15 bg-white/60 px-6 py-1.5 shadow-sm backdrop-blur-sm">
      {totalCredits === null ? (
        busy ? (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="h-2 w-2 animate-pulse rounded-full bg-primary" />
            {refreshing ? "Counting..." : "Estimating..."}
          </span>
        ) : (
          <span className="text-xs font-medium text-amber-600">
            Estimates unavailable
          </span>
        )
      ) : (
        <>
          <span className="text-xs text-muted-foreground">
            {partial ? "Min. estimate" : "Estimate"}
          </span>
          <span className="text-sm font-semibold tracking-tight text-primary">
            ~{totalCredits.toLocaleString()} credits
          </span>
          <ToolTip content={tooltipContent} side="bottom" width="260px" />
        </>
      )}

      <button
        type="button"
        onClick={onRefresh}
        disabled={busy}
        title={
          busy
            ? "Refreshing estimate"
            : stale
              ? "Re-count from source"
              : "Estimate updated"
        }
        className={`ml-0.5 flex h-5 w-5 items-center justify-center rounded-md transition-colors ${
          busy
            ? "cursor-not-allowed text-muted-foreground/50"
            : stale
              ? "text-primary hover:bg-primary/10"
              : "text-green-600 hover:bg-green-50"
        }`}
      >
        <RefreshCwIcon size={12} className={busy ? "animate-spin" : ""} />
      </button>
    </div>
  );
}
