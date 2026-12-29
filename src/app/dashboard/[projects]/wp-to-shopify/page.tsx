"use client";

import { useProjectContext } from "@/context";
import {
  MMC_RESOURCES,
  WOO_RESOURCES,
  WordPressResource,
  WordPressService,
} from "@/lib/sharedResources";
import { isShopifyProject } from "@/lib/dashboard-routes";
import {
  ExternalLinkIcon,
  FileTextIcon,
  ImageIcon,
  Loader2Icon,
  NewspaperIcon,
  ShoppingCartIcon,
  TagsIcon,
  Ticket,
  TriangleAlertIcon,
  UsersIcon,
} from "lucide-react";
import {
  ElementType,
  ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { cleanExpiredCache } from "@/lib/cache";
import { AssetCard } from "@/components/asset-card";
import { EstimateStrip } from "@/components/estimate-strip";
import { GlobalLoader } from "@/components";
import { SessionHeartbeat } from "@/components/session-heartbeat";
import { useEstimates } from "@/hooks/use-estimates";
import {
  isBulkImageResource,
  type ResourceEstimate,
} from "@/lib/estimate-utils";

const WORDPRESS_RESOURCE_CONFIG: Record<WordPressResource, WordPressService> = {
  posts: {
    type: "posts",
    label: "Posts",
    description: "Blog posts published on your WordPress site",
    icon: NewspaperIcon,
    accent: "bg-purple-500/10 text-purple-600",
  },

  pages: {
    type: "pages",
    label: "Pages",
    description: "Static pages on your WordPress site",
    icon: FileTextIcon,
    accent: "bg-blue-500/10 text-blue-600",
  },

  media: {
    type: "media",
    label: "Media",
    description: "Images and other media files from your WordPress site",
    icon: ImageIcon,
    accent: "bg-orange-500/10 text-orange-600",
  },

  categories: {
    type: "categories",
    label: "Categories & Tags",
    description: "Categories, tags, and other taxonomy terms",
    icon: TagsIcon,
    accent: "bg-teal-500/10 text-teal-600",
  },

  products: {
    type: "products",
    label: "Products",
    description: "Export your WooCommerce product catalog",
    icon: ShoppingCartIcon,
    accent: "bg-pink-500/10 text-pink-600",
  },

  orders: {
    type: "orders",
    label: "Orders",
    description: "Customer orders placed through WooCommerce",
    icon: ShoppingCartIcon,
    accent: "bg-green-500/10 text-green-600",
  },

  customers: {
    type: "customers",
    label: "Customers",
    description: "Export WooCommerce customer profiles and addresses",
    icon: UsersIcon,
    accent: "bg-teal-500/10 text-teal-600",
  },

  coupons: {
    type: "coupons",
    label: "Coupons",
    description: "WooCommerce discount and coupon codes",
    icon: Ticket,
    accent: "bg-amber-500/10 text-amber-600",
  },
};

type ConnectionStatusTag =
  "Checking..." | "Connected" | "Pending" | "Unverified" | "Not Connected";

const CONNECTION_STATUS_STYLES: Record<ConnectionStatusTag, string> = {
  "Checking...": "text-primary/60",
  Connected: "text-green-400",
  Pending: "text-amber-400",
  Unverified: "text-amber-400",
  "Not Connected": "text-red-400",
};

// Connector status is read live. A cached pre-connection response would make
// the panel keep showing "Not Connected" after the plugin had connected.

interface ShopifyImportConnection {
  id: string | null;
  projectName: string | null;
  shopDomain: string | null;
  status: string | null;
  connected: boolean;
  appInstalled?: boolean;
  verificationFailed?: boolean;
  channelProvisioned?: boolean;
  connectUrl: string | null;
  /**
   * A link that re-authorises an already connected store.
   *
   * Only present when the store is missing scopes the app now needs — the
   * case where the merchant has to approve access again before an import can
   * finish.
   */
  reconnectUrl?: string | null;
  /** The scopes this store has not approved, or null when they are unknown. */
  missingScopes?: string[] | null;
  /** Whether the store's granted scopes are known at all. */
  scopesKnown?: boolean;
  credentials?: Record<string, unknown> | null;
}

export default function WpToShopifyDashboard() {
  const { activeProject, wordPressData, setWordPressData } =
    useProjectContext();
  const isSuitableProject = !isShopifyProject(activeProject);
  const {
    estimates,
    totalCredits,
    loading: estimatesLoading,
    refreshing: estimatesRefreshing,
    partial: estimatesPartial,
    stale,
    refresh,
  } = useEstimates(activeProject);

  // Every hook in this component must be declared *before* the early returns
  // further down: `activeProject` is null on the first render (it is hydrated
  // from the route param), so bailing out early would render fewer hooks than
  // the follow-up render and React would throw "Rendered more hooks than
  // during the previous render".
  const [wpStatus, setWpStatus] = useState<ConnectionStatusTag>("Checking...");
  const [wpChecking, setWpChecking] = useState<boolean>(true);
  const [shopifyStatus, setShopifyStatus] =
    useState<ConnectionStatusTag>("Checking...");
  const [shopifyChecking, setShopifyChecking] = useState<boolean>(true);
  const [shopifyConnection, setShopifyConnection] =
    useState<ShopifyImportConnection | null>(null);
  /** Tracks total available count per resource for batched fetch progress. */
  const [resourceMeta, setResourceMeta] = useState<
    Record<string, { total: number; loaded: number }>
  >({});
  /** Tracks per-page progress during batched fetch. */
  const [resourceProgress, setResourceProgress] = useState<
    Record<string, { current: number; total: number } | null>
  >({});

  useEffect(() => {
    cleanExpiredCache({ prefix: "wp-cache:", session_Storage: true });

    // Remove the legacy WordPress connector-status cache. Older bundles
    // cached a pre-connection response here, which made the source chip remain
    // "Not Connected" even after the plugin had connected.
    if (activeProject) {
      sessionStorage.removeItem(`wp-cache:conn-wp-status:${activeProject}`);
    }
  }, [activeProject]);

  const checkWordPressConnection = useCallback(async () => {
    if (!activeProject || !isSuitableProject) return;

    setWpChecking(true);

    try {
      const res = await fetch("/api/wordpress/wordpress-connector/status", {
        cache: "no-store",
        headers: {
          "x-site": activeProject,
          "Content-Type": "Application/json",
        },
      });

      if (!res.ok) {
        throw new Error("Failed to verify WordPress connection");
      }

      const data = (await res.json()) as { source_status?: boolean };
      setWpStatus(data.source_status === true ? "Connected" : "Not Connected");
    } catch (error) {
      console.error("WordPress connection check failed:", error);
      setWpStatus("Not Connected");
    } finally {
      setWpChecking(false);
    }
  }, [activeProject, isSuitableProject]);

  const checkShopifyConnection = useCallback(async () => {
    if (!activeProject || !isSuitableProject) return;

    setShopifyChecking(true);

    try {
      // This state controls whether the merchant is told to install the
      // Shopify app. Never cache it: an uninstall must not leave a stale
      // "Connected" result in session storage after a reload.
      const res = await fetch(
        `/api/shopify/import-connection?project=${encodeURIComponent(
          activeProject,
        )}`,
        { cache: "no-store" },
      );

      if (!res.ok) {
        throw new Error("Failed to load the Shopify destination");
      }

      const data = (await res.json()) as ShopifyImportConnection;
      setShopifyConnection(data);

      let nextStatus: ConnectionStatusTag = "Not Connected";

      if (data.connected) {
        nextStatus = "Connected";
      } else if (data.status === "UNVERIFIED") {
        nextStatus = "Unverified";
      } else if (data.status === "PENDING") {
        nextStatus = "Pending";
      }

      setShopifyStatus(nextStatus);
    } catch (error) {
      console.error("Shopify connection check failed:", error);
      setShopifyConnection(null);
      setShopifyStatus("Not Connected");
    } finally {
      setShopifyChecking(false);
    }
  }, [activeProject, isSuitableProject]);

  useEffect(() => {
    checkWordPressConnection();
    checkShopifyConnection();
  }, [checkWordPressConnection, checkShopifyConnection]);

  // Live hand-off detection: the merchant completes Shopify OAuth in another
  // tab (the Connect link opens target="_blank"), so nothing pushes the flip
  // back to this dashboard — poll only while actually pending, and force a
  // fresh (cache-bypassing) check on window focus instead of requiring a
  // manual reload.
  useEffect(() => {
    if (!activeProject || !isSuitableProject || shopifyStatus === "Connected") {
      return;
    }

    const pollFresh = () => checkShopifyConnection();

    let timer: ReturnType<typeof setInterval> | null = null;

    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      if (!timer) timer = setInterval(pollFresh, 5000);
    };
    const onVisibility = () =>
      document.visibilityState === "visible" ? start() : stop();

    // Only poll while OAuth is actually in-flight ("Pending"); a plain
    // "Not Connected" destination would otherwise hit the API every 5s forever.
    if (shopifyStatus === "Pending") {
      start();
    }

    window.addEventListener("focus", pollFresh);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      window.removeEventListener("focus", pollFresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeProject, isSuitableProject, shopifyStatus, checkShopifyConnection]);

  // ---------------------------------------------------------------------------
  // Guards — these must stay *after* every hook above (see the note at the top
  // of the component) so the hook order never changes between renders.
  // ---------------------------------------------------------------------------

  // Show loading state if project is still being initialized
  if (!activeProject) {
    return <GlobalLoader />;
  }

  if (!isSuitableProject) {
    return <GlobalLoader />;
  }

  const shopifyConnectUrl = shopifyConnection?.connectUrl ?? null;
  /** Both sides must be connected before the merchant can browse resources. */
  const bothConnected =
    wpStatus === "Connected" && shopifyStatus === "Connected";
  // A store that authorised the app before a scope was added still holds the
  // old, narrower grant. Every write it is missing fails with "Not authorized"
  // part way through an import, so the dashboard offers the reconnect link
  // rather than letting the merchant discover it as a failed import.
  const shopifyReconnectUrl = shopifyConnection?.reconnectUrl ?? null;
  const shopifyMissingScopes = shopifyConnection?.missingScopes ?? [];

  async function fetchResource(resource: WordPressResource) {
    if (!activeProject) return false;

    const fetchPage = async (page: number, perPage = 50) => {
      const response = await fetch(
        `/api/wordpress/${resource}/fetch?page=${page}&per_page=${perPage}`,
        {
          headers: {
            "x-projectName": activeProject,
            asset: resource,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch ${resource} page ${page}`);
      }

      return response.json() as Promise<{
        items: any[];
        pagination: { page: number; per_page: number; total: number; total_pages: number };
      }>;
    };

    try {
      // Fetch page 1 first for immediate feedback.
      const first = await fetchPage(1, 50);

      setWordPressData((prev) => ({
        ...prev,
        [resource]: first.items,
      }));

      setResourceMeta((prev) => ({
        ...prev,
        [resource]: {
          total: first.pagination.total,
          loaded: first.items.length,
        },
      }));

      // Background-fetch remaining pages in bounded batches — up to
      // FETCH_CONCURRENCY pages in parallel, then advance the window.
      const FETCH_CONCURRENCY = 3;
      const totalPages = first.pagination.total_pages;
      if (totalPages > 1) {
        setResourceProgress((prev) => ({
          ...prev,
          [resource]: { current: 1, total: totalPages },
        }));
        void (async () => {
          const loadedItems: any[] = [...first.items];
          let failed = false;
          for (let start = 2; start <= totalPages && !failed; start += FETCH_CONCURRENCY) {
            const end = Math.min(start + FETCH_CONCURRENCY - 1, totalPages);
            const results = await Promise.all(
              Array.from({ length: end - start + 1 }, (_, i) =>
                fetchPage(start + i, 50).then(
                  (next) => ({ page: start + i, items: next.items, ok: true }),
                  (err) => {
                    console.error(`Failed to fetch ${resource} page ${start + i}:`, err);
                    return { page: start + i, items: [], ok: false };
                  },
                ),
              ),
            );
            for (const result of results) {
              if (!result.ok) {
                failed = true;
                break;
              }
              loadedItems.push(...result.items);
              setWordPressData((prev) => ({
                ...prev,
                [resource]: loadedItems,
              }));
              setResourceProgress((prev) => ({
                ...prev,
                [resource]: { current: result.page, total: totalPages },
              }));
              setResourceMeta((prev) => ({
                ...prev,
                [resource]: {
                  total: first.pagination.total,
                  loaded: loadedItems.length,
                },
              }));
            }
          }
          setResourceProgress((prev) => ({
            ...prev,
            [resource]: null,
          }));
        })();
      }

      return true;
    } catch (error) {
      console.error("Error fetching data", error);
      return false;
    }
  }

  function estimateFor(type: WordPressResource) {
    // Estimate keys are normalised to upper case by the estimator, while
    // WordPress resource slugs are lower case — match on the normalised key.
    const key = type.toUpperCase();
    const entry = estimates[key];
    if (!entry) return null;
    return {
      ...entry,
      isFree: isBulkImageResource(key) && entry.credits === 0,
    };
  }

  return (
    <div className="flex flex-col gap-6">
      <SessionHeartbeat />
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1.5">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-foreground">
              WordPress → Shopify
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Choose what to export from your WordPress site.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {bothConnected && (
            <EstimateStrip
              totalCredits={totalCredits}
              loading={estimatesLoading}
              refreshing={estimatesRefreshing}
              partial={estimatesPartial}
              stale={stale}
              onRefresh={refresh}
            />
          )}

          <ConnectionChip
            label="WordPress Source"
            status={wpStatus}
            busy={wpChecking}
            action={
              <button
                type="button"
                onClick={() => {
                  if (!wpChecking) checkWordPressConnection();
                }}
                disabled={wpChecking}
                title="Re-check WordPress connection"
                className="rounded-md p-1 text-primary/30 transition-colors hover:bg-primary/5 hover:text-primary/70 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Loader2Icon
                  size={13}
                  className={wpChecking ? "animate-spin" : ""}
                />
              </button>
            }
          />

          <ConnectionChip
            label="Shopify Destination"
            status={shopifyStatus}
            busy={shopifyChecking}
            title={shopifyConnection?.shopDomain ?? undefined}
            action={
              <div className="flex items-center gap-0.5">
                {shopifyStatus === "Pending" && shopifyConnectUrl && (
                  <a
                    href={shopifyConnectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Approve app access on Shopify"
                    className="inline-flex items-center gap-1 rounded-md border border-primary/15 bg-primary/5 px-2 py-0.5 text-[11px] font-medium leading-5 text-primary transition-colors hover:bg-primary/10"
                  >
                    {shopifyConnection?.appInstalled === false
                      ? "Install"
                      : "Reconnect"}
                    <ExternalLinkIcon size={11} />
                  </a>
                )}

                {/* A connected store that is missing a scope gets a reconnect
                    link instead: the channel is live, only the approval is
                    not. */}
                {shopifyStatus === "Connected" && shopifyReconnectUrl && (
                  <a
                    href={shopifyReconnectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Approve the additional access this import needs"
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium leading-5 text-amber-700 transition-colors hover:bg-amber-500/20"
                  >
                    Reconnect
                    <ExternalLinkIcon size={11} />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (!shopifyChecking) checkShopifyConnection();
                  }}
                  disabled={shopifyChecking}
                  title="Re-check Shopify connection"
                  className="rounded-md p-1 text-primary/30 transition-colors hover:bg-primary/5 hover:text-primary/70 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Loader2Icon
                    size={13}
                    className={shopifyChecking ? "animate-spin" : ""}
                  />
                </button>
              </div>
            }
          />
        </div>
      </div>

      {shopifyStatus === "Pending" && (
        <p className="-mt-1 mb-2 flex items-center gap-1.5 text-[11px] font-medium text-primary/45">
          <Loader2Icon size={11} className="animate-spin" />
          {shopifyConnection?.channelProvisioned === false
            ? "Channel provisioning missing on Migration Master side — re-save the project to backfill."
            : shopifyConnection?.appInstalled === false
              ? "The Shopify app is not installed for this store — install and approve it to continue."
              : "Waiting on Shopify approval — this panel refreshes automatically once you approve."}
        </p>
      )}

      {shopifyStatus === "Unverified" && (
        <p className="-mt-1 mb-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-700">
          <TriangleAlertIcon size={11} className="shrink-0" />
          The Shopify connector could not verify the app installation. Re-check
          the connection before starting an import.
        </p>
      )}

      {/* The channel is connected but the store has not approved everything
          the app asks for. Without this the merchant finds out when an import
          fails, with no way to tell why. */}
      {shopifyStatus === "Connected" && shopifyMissingScopes.length > 0 && (
        <p className="-mt-1 mb-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-amber-700">
          <TriangleAlertIcon size={11} className="shrink-0" />
          <span>
            This store still needs to approve{" "}
            {shopifyMissingScopes.length === 1
              ? "1 permission"
              : `${shopifyMissingScopes.length} permissions`}{" "}
            before some imports can run — use Reconnect to approve them.
          </span>
        </p>
      )}

      {bothConnected ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[...MMC_RESOURCES, ...WOO_RESOURCES].map((assetType) => {
          const type = assetType.toLocaleLowerCase() as WordPressResource;
          const config = WORDPRESS_RESOURCE_CONFIG[type];
          const count = (wordPressData[assetType] as any[]).length;
          const meta = resourceMeta[assetType];
          const entry = estimateFor(assetType);

          return (
            <WpAssetCard
              key={assetType}
              type={assetType}
              label={config.label}
              description={config.description}
              icon={config.icon}
              accent={config.accent}
              count={count}
              totalCount={meta?.total ?? null}
              fetchProgress={resourceProgress[assetType] ?? null}
              activeProject={activeProject}
              fetchResource={fetchResource}
              estimate={entry}
              estimateLoading={estimatesLoading}
            />
          );
        })}
      </div>
    ) : (
      <div className="rounded-lg border border-primary/10 bg-primary/[0.02] px-5 py-6">
        <h3 className="text-sm font-semibold text-foreground">
          Connect both sides to start
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          The resource grid and credit estimates appear once both your WordPress
          source and Shopify destination are connected.
        </p>
        {wpStatus !== "Connected" && (
          <p className="text-[11px] text-red-400 mt-2">
            WordPress Source: Not Connected
          </p>
        )}
        {shopifyStatus !== "Connected" && (
          <p className="text-[11px] text-red-400 mt-1">
            Shopify Destination: Not Connected
          </p>
        )}
      </div>
    )}
    </div>
  );
}

function WpAssetCard({
  type,
  label,
  description,
  icon: Icon,
  accent,
  count,
  totalCount,
  fetchProgress,
  activeProject,
  fetchResource,
  estimate,
  estimateLoading,
}: {
  type: WordPressResource;
  label: string;
  description: string;
  icon: ElementType;
  accent: string;
  count: number;
  totalCount?: number | null;
  fetchProgress?: { current: number; total: number } | null;
  activeProject: string;
  fetchResource: (resource: WordPressResource) => Promise<boolean>;
  estimate: (ResourceEstimate & { isFree: boolean }) | null;
  estimateLoading: boolean;
}) {
  const [assetLoading, setAssetLoading] = useState(false);

  return (
    <AssetCard
      type={type}
      label={label}
      description={description}
      icon={({ className }: { className?: string }) => (
        <Icon size={20} className={className} />
      )}
      accent={accent}
      count={assetLoading ? null : count}
      totalCount={assetLoading ? null : totalCount}
      fetchProgress={fetchProgress}
      isLoading={assetLoading}
      onFetch={async () => {
        setAssetLoading(true);
        try {
          await fetchResource(type);
        } finally {
          setAssetLoading(false);
        }
      }}
      exportHref={`/dashboard/${encodeURIComponent(activeProject)}/export/${WORDPRESS_RESOURCE_CONFIG[type].type}`}
      estimate={estimate}
      estimateLoading={estimateLoading}
    />
  );
}

function ConnectionChip({
  label,
  status,
  busy,
  action,
  title,
}: {
  label: string;
  status: ConnectionStatusTag;
  busy?: boolean;
  action?: ReactNode;
  title?: string;
}) {
  const tone = CONNECTION_STATUS_STYLES[busy ? "Checking..." : status];

  return (
    <div
      title={title}
      className="inline-flex h-8 items-center gap-2 rounded-lg border border-primary/10 bg-background py-1 pl-2.5 pr-1.5 text-xs shadow-sm"
    >
      <span className="relative flex h-1.5 w-1.5 shrink-0">
        {status === "Connected" && !busy && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full ${tone} opacity-60`}
          />
        )}
        <span
          className={`relative inline-flex h-1.5 w-1.5 rounded-full ${tone} ${
            busy ? "animate-pulse" : ""
          }`}
        />
      </span>

      <span className="font-medium text-primary/60">{label}</span>

      <span className={`font-medium tracking-tight ${tone}`}>
        {busy ? "Checking..." : status}
      </span>

      <span className="h-3 w-px bg-primary/10" />

      {action}
    </div>
  );
}
