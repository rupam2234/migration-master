"use client";

import { useProjectContext } from "@/context";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Store,
  Trash2,
  XCircle,
  Settings as SettingsIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isShopifyProject } from "@/lib/dashboard-routes";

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

  return (
    <div className="flex-1 space-y-6">
      {/* Page Header */}
      <div className="border-b border-border pb-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">
                Project Settings
              </h1>
              <SettingsIcon size={16} className="text-muted-foreground" />
            </div>
            <p className="text-sm text-muted-foreground">
              View connection status, resync credentials, or manage this store
              project.
            </p>
          </div>
        </div>
      </div>

      {/* Shopify Connection Card */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border p-6 pb-5">
          <div className="flex items-center gap-3">
            <div className="hidden h-10 w-10 items-center justify-center rounded-lg border border-primary/10 bg-primary/5 text-primary/70 md:flex">
              <Store className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {isReverseFlow
                  ? "Migration Connection Status"
                  : "Shopify Connection Status"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {isReverseFlow ? "WordPress Source" : "Store Domain"}:{" "}
                <span className="font-mono text-foreground/80">
                  {isReverseFlow
                    ? (details?.sourceAddress ?? activeProject ?? "None")
                    : (details?.shopDomain ?? activeProject ?? "None")}
                </span>
              </p>
            </div>
          </div>

          {/* Status Badge */}
          {loading ? (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Checking...
            </div>
          ) : isConnected ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              Connected
            </span>
          ) : isPending ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700">
              <Clock className="h-3.5 w-3.5 text-amber-500" />
              Pending Authorization
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
              <XCircle className="h-3.5 w-3.5 text-red-500" />
              Disconnected
            </span>
          )}
        </div>

        {error && (
          <div className="mx-6 mt-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Details List */}
        <div className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-2">
          <div className="rounded-lg border border-primary/10 bg-muted/40 p-4">
            <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {isReverseFlow ? "WordPress Source" : "Shop Domain"}
            </span>
            <span className="mt-1.5 block truncate font-mono text-sm font-semibold text-foreground">
              {isReverseFlow
                ? (details?.sourceAddress ?? activeProject ?? "None")
                : (details?.shopDomain ?? activeProject ?? "None")}
            </span>
          </div>

          <div className="rounded-lg border border-primary/10 bg-muted/40 p-4">
            <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {isReverseFlow ? "Shopify Destination" : "API Status"}
            </span>
            <span className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
              {isReverseFlow ? (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <span className="truncate font-mono">
                    {displayShopDomain}
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Active GraphQL & REST Access
                </>
              )}
            </span>
          </div>

          {details?.createdAt && (
            <div className="rounded-lg border border-primary/10 bg-muted/40 p-4">
              <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Connected Since
              </span>
              <span className="mt-1.5 block text-sm text-foreground/80">
                {new Date(details.createdAt).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          )}

          {details?.updatedAt && (
            <div className="rounded-lg border border-primary/10 bg-muted/40 p-4">
              <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Last Status Check
              </span>
              <span className="mt-1.5 block text-sm text-foreground/80">
                {new Date(details.updatedAt).toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          )}
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-3 border-t border-border px-6 py-5">
          <Button
            type="button"
            onClick={handleResync}
            disabled={resyncing || !activeProject}
          >
            {resyncing ? (
              <>
                <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                Redirecting to Shopify...
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                Resync Connection
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={fetchConnectionStatus}
            disabled={loading}
          >
            <RefreshCw
              className={`mr-2 h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Refresh Status
          </Button>
        </div>
      </Card>

      {/* Danger Zone: Delete Project Card */}
      <Card className="border-destructive/30 bg-destructive/[0.03]">
        <div className="flex flex-wrap items-start justify-between gap-5 p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Delete Project
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Deleting this project removes the Shopify connection, stored
                credentials, and recorded export history for{" "}
                <strong className="font-mono text-foreground">
                  {activeProject}
                </strong>
                . This action cannot be undone.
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
          >
            <Trash2 className="mr-2 h-3.5 w-3.5" />
            Delete Project
          </Button>
        </div>
      </Card>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-5 rounded-lg border border-border bg-card p-6 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-foreground">
                  Confirm Project Deletion
                </h3>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  Store: <span className="font-mono">{activeProject}</span>
                </p>
              </div>
            </div>

            <p className="text-sm leading-relaxed text-muted-foreground">
              Are you sure you want to delete this project? To confirm, type{" "}
              <span className="font-semibold text-foreground underline">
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
              className="focus-visible:ring-destructive"
            />

            {deleteError && (
              <p className="text-sm font-medium text-destructive">
                {deleteError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowDeleteModal(false)}
                disabled={deleting}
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
              >
                {deleting ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    Deleting...
                  </>
                ) : (
                  <>
                    <Trash2 className="mr-2 h-3.5 w-3.5" />
                    Delete Permanently
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
