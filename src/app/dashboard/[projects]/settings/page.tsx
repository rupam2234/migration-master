"use client";

import { useProjectContext } from "@/context";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isShopifyProject } from "@/lib/dashboard-routes";
import { Trash, Wifi } from "lucide-react";

interface ConnectionDetails {
  shopDomain?: string;
  projectName?: string;
  status: string;
  sourceStatus?: string;
  sourceAddress?: string;
  createdAt?: string;
  updatedAt?: string;
  expiresAt?: string;
  refreshTokenExpiresAt?: string;
  connectUrl?: string | null;
  reconnectUrl?: string | null;
  resyncUrl?: string | null;
}

// Theme palette (matches homepage design system)
const PAPER = "#f8f7f4";
const PAPER_DEEP = "#e6dfd0";
const PAPER_LINE = "#d5cbb4";
const INK = "#1c2b33";
const INK_SOFT = "#46555c";
const ROUTE = "#2f6f62";
const STAMP = "#a23b2e";

// RGBA variants for opacity badges (Tailwind opacity modifiers don't work with CSS vars)
const ROUTE_BG_10 = "rgba(47, 111, 98, 0.1)";
const ROUTE_BORDER_30 = "rgba(47, 111, 98, 0.3)";
const STAMP_BG_10 = "rgba(162, 59, 46, 0.1)";
const STAMP_BORDER_30 = "rgba(162, 59, 46, 0.3)";
const STAMP_BORDER_20 = "rgba(162, 59, 46, 0.2)";
const STAMP_BG_20 = "rgba(162, 59, 46, 0.2)";
const PAPER_LINE_BORDER_50 = "rgba(213, 203, 180, 0.5)";

export default function ProjectSettings() {
  const { activeProject, setActiveProject, allProjects, setAllProjects } =
    useProjectContext();
  const router = useRouter();

  const [loading, setLoading] = useState<boolean>(true);
  const [details, setDetails] = useState<ConnectionDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resyncing, setResyncing] = useState<boolean>(false);
  const [showDeleteModal, setShowDeleteModal] = useState<boolean>(false);
  const [confirmInput, setConfirmInput] = useState<string>("");
  const [deleting, setDeleting] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const fetchConnectionStatus = useCallback(async () => {
    if (!activeProject) return;

    try {
      setLoading(true);
      setError(null);
      setDetails(null);

      const isShopifySource = isShopifyProject(activeProject);
      const res = await fetch(
        isShopifySource
          ? `/api/shopify/connection-status?shop=${encodeURIComponent(activeProject)}`
          : `/api/shopify/import-connection?project=${encodeURIComponent(activeProject)}`,
        { cache: "no-store" },
      );

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || "Failed to fetch connection status");
      }

      const data: ConnectionDetails = await res.json();
      setDetails(data);
    } catch (err: any) {
      setError(err?.message || "An error occurred fetching connection status");
    } finally {
      setLoading(false);
    }
  }, [activeProject]);

  useEffect(() => {
    fetchConnectionStatus();
  }, [fetchConnectionStatus]);

  const handleResync = () => {
    if (!activeProject) return;
    setResyncing(true);

    if (!isShopifyProject(activeProject)) {
      const url =
        details?.resyncUrl ?? details?.reconnectUrl ?? details?.connectUrl;
      if (!url) {
        setError("Reauthorization is not available for this project.");
        setResyncing(false);
        return;
      }
      window.location.href = url;
      return;
    }

    // Redirect to Shopify connection authorization flow
    window.location.href = `/api/shopify/connect?shop=${encodeURIComponent(
      activeProject,
    )}`;
  };

  const handleDeleteProject = async () => {
    if (!activeProject) return;

    try {
      setDeleting(true);
      setDeleteError(null);

      const res = await fetch("/api/shopify/delete-project", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ shopDomain: activeProject }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || "Failed to delete project");
      }

      // Clean context state
      const updatedProjects = allProjects.filter((p) => p !== activeProject);
      setAllProjects(updatedProjects);
      setActiveProject(updatedProjects.length > 0 ? updatedProjects[0] : null);

      setShowDeleteModal(false);
      router.push("/dashboard");
    } catch (err: any) {
      setDeleteError(err?.message || "Failed to delete project");
    } finally {
      setDeleting(false);
    }
  };

  const status = details?.status ?? "DISCONNECTED";
  const isReverseFlow = Boolean(
    activeProject && !isShopifyProject(activeProject),
  );
  const isSourceConnected =
    !isReverseFlow || details?.sourceStatus === "CONNECTED";
  const isConnected = status === "CONNECTED" && isSourceConnected;
  const isPending = status === "PENDING" || status === "PENDING_CONNECTOR";
  const displayShopDomain =
    details?.shopDomain ?? details?.sourceAddress ?? activeProject ?? "None";

  const cardStyle = {
    borderColor: PAPER_LINE_BORDER_50,
    borderStyle: "solid",
    borderWidth: "1px",
  } as const;

  const dateFormat: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  };

  function InfoCard({ label, value }: { label: string; value: string }) {
    return (
      <div className="rounded-lg bg-[var(--paper)] p-4" style={cardStyle}>
        <span className="block text-xs font-medium uppercase tracking-wide text-[var(--ink-soft)]">
          {label}
        </span>
        <span className="mt-1.5 block text-sm text-[var(--ink-soft)]">
          {value}
        </span>
      </div>
    );
  }

  function InfoCardSkeleton() {
    return (
      <div
        className="rounded-lg bg-[var(--paper)] p-4"
        style={cardStyle}
        aria-hidden="true"
      >
        {/* matches text-xs line height (16px) */}
        <div className="h-4 w-24 animate-pulse rounded bg-[var(--ink-soft)]/15" />
        {/* matches mt-1.5 + text-sm line height (20px) */}
        <div className="mt-1.5 h-5 w-40 animate-pulse rounded bg-[var(--ink-soft)]/15" />
      </div>
    );
  }

  return (
    <div
      className="flex-1 space-y-6"
      style={{
        background: PAPER,
        ...({
          "--paper": PAPER,
          "--paper-deep": PAPER_DEEP,
          "--paper-line": PAPER_LINE,
          "--ink": INK,
          "--ink-soft": INK_SOFT,
          "--route": ROUTE,
          "--stamp": STAMP,
        } as React.CSSProperties),
      }}
    >
      {/* Page Header */}
      <div>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-[var(--ink)]">
              Project Settings
            </h1>
            <p className="text-sm text-[var(--ink-soft)]">
              View connection status, resync credentials, or manage this store
              project.
            </p>
          </div>
        </div>
      </div>

      {/* Connection Status Card */}
      <Card
        className="overflow-hidden"
        style={{
          background: PAPER_DEEP,
          border: `1px solid ${PAPER_LINE}`,
        }}
      >
        <div
          className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--paper-line)] p-6 pb-5"
          style={{ borderColor: PAPER_LINE }}
        >
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Wifi
                size={30}
                className="border rounded-full p-1 border-primary/20"
              />
              <h2 className="text-base font-semibold text-[var(--ink)]">
                {isReverseFlow
                  ? "Migration Connection Status"
                  : "Shopify Connection Status"}
              </h2>
              {/* <p className="mt-1 text-sm text-[var(--ink-soft)]">
                {isReverseFlow ? "WordPress Source" : "Store Domain"}:{" "}
                <span className="font-mono text-[var(--ink)]/80">
                  {isReverseFlow
                    ? (details?.sourceAddress ?? activeProject ?? "None")
                    : (details?.shopDomain ?? activeProject ?? "None")}
                </span>
              </p> */}
            </div>
          </div>

          {/* Status Badge */}
          {loading ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--ink-soft)] animate-pulse"
              style={{
                borderColor: PAPER_LINE_BORDER_50,
                backgroundColor: PAPER,
                borderStyle: "solid",
                borderWidth: "1px",
              }}
            >
              Checking…
            </span>
          ) : isConnected ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--route)]"
              style={{
                borderColor: ROUTE_BORDER_30,
                backgroundColor: ROUTE_BG_10,
                borderStyle: "solid",
                borderWidth: "1px",
              }}
            >
              Connected
            </span>
          ) : isPending ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#d97706]/30 bg-[#d97706]/10 px-3 py-1 text-xs font-medium text-[#d97706]">
              Pending Authorization
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-[var(--stamp)]"
              style={{
                borderColor: STAMP_BORDER_30,
                backgroundColor: STAMP_BG_10,
                borderStyle: "solid",
                borderWidth: "1px",
              }}
            >
              Disconnected
            </span>
          )}
        </div>

        {error && (
          <div
            className="mx-6 mt-5 rounded-lg p-3 text-sm text-[var(--stamp)]"
            style={{
              borderColor: STAMP_BORDER_20,
              backgroundColor: STAMP_BG_20,
              borderStyle: "solid",
              borderWidth: "1px",
            }}
          >
            {error}
          </div>
        )}

        {/* Details List */}
        <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
          <div
            className="rounded-lg bg-[var(--paper)] p-4"
            style={{
              borderColor: PAPER_LINE_BORDER_50,
              borderStyle: "solid",
              borderWidth: "1px",
            }}
          >
            <span className="block text-xs font-medium uppercase tracking-wide text-[var(--ink-soft)]">
              {isReverseFlow ? "WordPress Source" : "Shop Domain"}
            </span>
            <span className="mt-1.5 block truncate text-sm font-semibold text-[var(--ink)]">
              {isReverseFlow
                ? (details?.sourceAddress ?? activeProject ?? "None")
                : (details?.shopDomain ?? activeProject ?? "None")}
            </span>
          </div>

          <div
            className="rounded-lg bg-[var(--paper)] p-4"
            style={{
              borderColor: PAPER_LINE_BORDER_50,
              borderStyle: "solid",
              borderWidth: "1px",
            }}
          >
            <span className="block text-xs font-medium uppercase tracking-wide text-[var(--ink-soft)]">
              {isReverseFlow ? "Shopify Destination" : "API Status"}
            </span>
            <span className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
              {isReverseFlow ? (
                <>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--route)] text-[10px] font-semibold"
                    style={{
                      borderColor: ROUTE_BORDER_30,
                      backgroundColor: ROUTE_BG_10,
                      borderStyle: "solid",
                      borderWidth: "1px",
                    }}
                  >
                    Active
                  </span>
                  <span className="truncate font-mono">
                    {displayShopDomain}
                  </span>
                </>
              ) : (
                <>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[var(--route)] text-[10px] font-semibold"
                    style={{
                      borderColor: ROUTE_BORDER_30,
                      backgroundColor: ROUTE_BG_10,
                      borderStyle: "solid",
                      borderWidth: "1px",
                    }}
                  >
                    Active
                  </span>
                  Active GraphQL & REST Access
                </>
              )}
            </span>
          </div>

          {!details?.createdAt ? (
            <>
              <InfoCardSkeleton />
              <InfoCardSkeleton />
            </>
          ) : (
            <>
              {details?.createdAt && (
                <InfoCard
                  label="Connected Since"
                  value={new Date(details.createdAt).toLocaleDateString(
                    undefined,
                    dateFormat,
                  )}
                />
              )}

              {details?.updatedAt && (
                <InfoCard
                  label="Last Status Check"
                  value={new Date(details.updatedAt).toLocaleDateString(
                    undefined,
                    dateFormat,
                  )}
                />
              )}
            </>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--paper-line)] px-6 py-5">
          <Button
            type="button"
            onClick={handleResync}
            disabled={resyncing || !activeProject}
            className="bg-[var(--route)] text-[#f8f7f4] hover:bg-[var(--route)]/90 border-transparent shadow-none"
          >
            {resyncing ? (
              <>
                <span className="animate-pulse inline-block h-3.5 w-3.5 rounded-full bg-[#f8f7f4] mr-2"></span>
                Redirecting to Shopify…
              </>
            ) : (
              <>Resync Connection</>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={fetchConnectionStatus}
            disabled={loading}
            className="border-[var(--paper-line)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-deep)]"
          >
            Refresh Status
          </Button>
        </div>
      </Card>

      {/* Danger Zone: Delete Project Card */}
      <Card
        className="border-[var(--stamp)]/30 bg-[var(--stamp)]/[0.03]"
        style={{ borderColor: `${STAMP}4D`, backgroundColor: `${STAMP}08` }}
      >
        <div className="flex flex-wrap items-start justify-between gap-5 p-6">
          <div className="flex items-start gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Trash size={18} className="fill-red-200" />
                <h2 className="text-base font-semibold text-[var(--ink)]">
                  Delete Project
                </h2>
              </div>

              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--ink-soft)]">
                Deleting this project removes the Shopify connection, stored
                credentials, and recorded export history for{" "}
                <strong className="text-[var(--ink)]">{activeProject}</strong>.
                This action cannot be undone.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              setConfirmInput("");
              setDeleteError(null);
              setShowDeleteModal(true);
            }}
            className="bg-[var(--stamp)] text-[#f8f7f4] hover:bg-[var(--stamp)]/60 border-transparent shadow-none"
          >
            Delete Project
          </Button>
        </div>
      </Card>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-5 rounded-lg border border-[var(--paper-line)] bg-[var(--paper-deep)] p-6 shadow-xl">
            <div className="flex items-center gap-3">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-full px-2 py-1 text-[var(--stamp)]"
                style={{
                  borderColor: STAMP_BORDER_20,
                  backgroundColor: STAMP_BG_10,
                  borderStyle: "solid",
                  borderWidth: "1px",
                }}
              >
                <span className="font-bold text-[var(--stamp)] text-xs">!</span>
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--ink)]">
                  Confirm Project Deletion
                </h3>
                <p className="mt-0.5 text-sm text-[var(--ink-soft)]">
                  Store: <span className="font-mono">{activeProject}</span>
                </p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-[var(--ink-soft)]">
              Are you sure you want to delete this project? To confirm, type{" "}
              <span className="font-semibold text-[var(--ink)] underline underline-offset-4">
                delete
              </span>{" "}
              below.
            </p>

            <Input
              type="text"
              value={confirmInput}
              onChange={(e) => setConfirmInput(e.target.value)}
              placeholder='Type "delete" to confirm'
              aria-label="Type delete to confirm project deletion"
              className="border-[var(--paper-line)] bg-[var(--paper)] text-[var(--ink)] focus-visible:ring-[var(--route)] focus-visible:ring-1"
            />

            {deleteError && (
              <p className="text-sm font-medium text-[var(--stamp)]">
                {deleteError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
                className="border-[var(--paper-line)] bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-deep)]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={handleDeleteProject}
                disabled={
                  confirmInput.trim().toLowerCase() !== "delete" || deleting
                }
                className="bg-[var(--stamp)] text-[#f8f7f4] hover:bg-[var(--stamp)]/90 border-transparent shadow-none"
              >
                {deleting ? (
                  <>
                    <span className="animate-pulse inline-block h-3.5 w-3.5 rounded-full bg-[#f8f7f4] mr-2"></span>
                    Deleting…
                  </>
                ) : (
                  <>Delete Permanently</>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
