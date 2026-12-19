"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleSlash,
  Download,
  ShoppingBag,
} from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  availableResources,
  isSetupReady,
  requirementsFor,
  RESOURCE_LABELS,
  type MigrationDirection,
  type SetupRequirement,
} from "@/lib/setup-requirements";
import type { WordPressResource } from "@/lib/sharedResources";
import type { DetectedCapabilities } from "@/lib/wp-capabilities";

type ConnectorInfo = {
  projectName: string;
  downloadUrl: string;
};

type ShopifyDestinationConnection = {
  shopDomain: string | null;
  status: string | null;
  connected: boolean;
  appInstalled?: boolean;
  reauthorizationRequired?: boolean;
  verificationFailed?: boolean;
  channelProvisioned: boolean;
  connectUrl: string | null;
  reconnectUrl?: string | null;
  missingScopes?: string[] | null;
};

type Step = "direction" | "woocommerce" | "resources" | "setup";

export default function AddSite() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("direction");

  // Answers
  const [direction, setDirection] = useState<MigrationDirection | null>(null);
  const [hasWooCommerce, setHasWooCommerce] = useState<boolean | null>(null);
  const [resources, setResources] = useState<WordPressResource[]>([]);

  // Connection details
  const [shopDomain, setShopDomain] = useState("");
  const [sourceIdentifier, setSourceIdentifier] = useState("");
  const [destinationIdentifier, setDestinationIdentifier] = useState("");

  const [error, setError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [isCreatingPreset, setIsCreatingPreset] = useState(false);
  const [connectorInfo, setConnectorInfo] = useState<ConnectorInfo | null>(
    null,
  );
  const [shopifyDestination, setShopifyDestination] =
    useState<ShopifyDestinationConnection | null>(null);

  const isWordPressSource = direction === "wp_to_shopify";

  // The questionnaire must ask about WooCommerce because it renders before any
  // connection exists. Once the project is created and the plugin is installed
  // we can read the real answer; this polls for it so the checklist can correct
  // a wrong guess instead of sending the merchant after data their site cannot
  // supply. `null` means "not known yet", which is distinct from "no".
  const [detected, setDetected] = useState<DetectedCapabilities | null>(null);

  const projectNameForProbe = connectorInfo?.projectName ?? "";
  // A confirmed connection needs no further polling: the site cannot un-install
  // the plugin mid-screen, and continuing would re-probe the merchant's
  // WordPress every few seconds for the rest of the session.
  const isConnected = detected?.reachable === true;

  // The detected answer wins once known: it comes from the site rather than from
  // the merchant, who had to guess before the plugin existed. `null` keeps the
  // stated answer so the checklist still renders before installation. Declared
  // before its consumers below, since it depends only on state.
  const effectiveWooCommerce = detected?.wooCommerce ?? !!hasWooCommerce;

  useEffect(() => {
    if (!projectNameForProbe || isConnected) return;

    let cancelled = false;
    // One timer at a time, not two. The delay widens after each unanswered
    // probe: activation usually happens within a minute or two, but a merchant
    // who has stepped away should not be generating requests indefinitely.
    let delayMs = 4000;
    let timer: ReturnType<typeof setTimeout>;

    async function probe() {
      try {
        const res = await fetch(
          `/api/wordpress/migration/capabilities?wooCommerce=${
            hasWooCommerce ? "true" : "false"
          }`,
          { headers: { "x-projectName": projectNameForProbe } },
        );

        if (cancelled) return;

        if (!res.ok) {
          delayMs = Math.min(delayMs * 2, 30000);
          timer = setTimeout(probe, delayMs);
          return;
        }

        const data = (await res.json()) as DetectedCapabilities;
        if (cancelled) return;
        setDetected(data);

        // Keep watching only while the plugin has not answered. A reachable site
        // is terminal, so this stops for good rather than slowing down.
        if (!data.reachable) {
          delayMs = Math.min(delayMs * 2, 30000);
          timer = setTimeout(probe, delayMs);
        }
      } catch {
        if (cancelled) return;
        delayMs = Math.min(delayMs * 2, 30000);
        timer = setTimeout(probe, delayMs);
      }
    }

    void probe();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [projectNameForProbe, hasWooCommerce, isConnected]);

  // The destination Shopify app is a separate requirement from the WordPress
  // source plugin. A merchant may have installed the app for an earlier
  // migration, but this project still needs its own authorization and channel.
  // Poll until that project-specific connection is ready.
  useEffect(() => {
    if (!projectNameForProbe) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function checkDestination() {
      try {
        const res = await fetch(
          `/api/shopify/import-connection?project=${encodeURIComponent(
            projectNameForProbe,
          )}`,
        );
        if (!res.ok) throw new Error("Failed to check Shopify destination");

        const data = (await res.json()) as ShopifyDestinationConnection;
        if (cancelled) return;
        setShopifyDestination(data);

        if (!data.connected || (data.missingScopes?.length ?? 0) > 0) {
          timer = setTimeout(checkDestination, 5000);
        }
      } catch {
        if (!cancelled) timer = setTimeout(checkDestination, 5000);
      }
    }

    void checkDestination();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [projectNameForProbe]);

  // Uses the detected value for the same reason the checklist does: blocking on a
  // stale guess would trap a merchant whose site we have since confirmed.
  const blocked = useMemo(
    () =>
      direction !== null &&
      !isSetupReady({
        direction,
        hasWooCommerce: effectiveWooCommerce,
        resources,
      }),
    [direction, effectiveWooCommerce, resources],
  );

  const requirements = useMemo(
    () =>
      direction
        ? requirementsFor({
            direction,
            hasWooCommerce: effectiveWooCommerce,
            resources,
          })
        : [],
    [direction, effectiveWooCommerce, resources],
  );

  const offeredResources = useMemo(
    () =>
      availableResources(isWordPressSource && !!hasWooCommerce).filter(
        // Media is a byproduct of the other resources rather than something a
        // merchant migrates on its own, so it is not offered as a choice.
        (resource) => resource !== "media",
      ),
    [isWordPressSource, hasWooCommerce],
  );

  function connectShopify() {
    setError("");

    let shop = shopDomain.trim();

    if (!shop) {
      setError("Please enter your Shopify store domain.");
      return;
    }

    // Normalize domain
    shop = shop
      .replace("https://", "")
      .replace("http://", "")
      .replace(/\/$/, "");

    if (!shop.endsWith(".myshopify.com")) {
      setError(
        "Please enter a valid Shopify domain (e.g. your-store.myshopify.com).",
      );
      return;
    }

    setIsConnecting(true);
    window.location.href = `/api/shopify/connect?shop=${encodeURIComponent(shop)}`;
  }

  function toggleResource(resource: WordPressResource) {
    setResources((current) =>
      current.includes(resource)
        ? current.filter((entry) => entry !== resource)
        : [...current, resource],
    );
  }

  async function createPresetProject() {
    setError("");
    setConnectorInfo(null);
    setDetected(null);
    setShopifyDestination(null);

    const trimmedSourceIdentifier = sourceIdentifier.trim();
    const trimmedDestinationIdentifier = destinationIdentifier.trim();
    const projectName = normalizeHostname(trimmedSourceIdentifier);

    if (!projectName || !trimmedDestinationIdentifier) {
      setError("Please fill out the source and destination fields.");
      return;
    }

    setIsCreatingPreset(true);

    try {
      const res = await fetch("/api/wordpress/wp-settings/set", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          project_name: projectName,
          // Derived from the answers rather than asked as raw platform names,
          // so the pair can never be contradictory (two Shopifs, two WordPress).
          source_platform: "WordPress",
          destination_platform: "Shopify",
          source_address: trimmedSourceIdentifier,
          destination_address: trimmedDestinationIdentifier,
          source_status: "PENDING",
          destination_status: "PENDING",
          // Creating this wizard for an existing WordPress source is an
          // explicit request to start the connector handshake again. The
          // endpoint preserves the live token for ordinary idempotent saves.
          restart_connector: true,
          settings: {
            // Recorded so the dashboard can show the merchant's own selections
            // instead of asking again, and so support can see what they intended.
            setup_answers: {
              direction,
              has_woo_commerce: !!hasWooCommerce,
              resources,
            },
          },
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const serverMessage =
          typeof data?.message === "string" && data.message.trim()
            ? data.message.trim()
            : `Failed to create migration project (${res.status})`;

        throw new Error(
          res.status === 401
            ? `${serverMessage}. Your session may have expired — sign in again and retry.`
            : serverMessage,
        );
      }

      const connectorToken: string | undefined = data?.connector?.token;

      if (connectorToken) {
        setConnectorInfo({
          projectName,
          downloadUrl:
            data?.connector?.downloadUrl ??
            `/api/wordpress/wordpress-connector/download?token=${encodeURIComponent(
              connectorToken,
            )}&appUrl=${encodeURIComponent(
              process.env.NEXT_PUBLIC_APP_URL ?? window.location.origin,
            )}&projectName=${encodeURIComponent(projectName)}`,
        });
        setIsCreatingPreset(false);
        return;
      }

      router.push(
        `/dashboard/${encodeURIComponent(projectName)}/wp-to-shopify`,
      );
      router.refresh();
    } catch (err: any) {
      setError(err?.message || "Failed to create migration project");
    } finally {
      setIsCreatingPreset(false);
    }
  }

  if (connectorInfo) {
    return (
      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-gray-900">
            Connect your stores
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            WordPress-to-Shopify needs both connectors: the WordPress Connector
            plugin to read your source and the Migration Master Shopify app to
            write your destination.
          </p>
        </div>

        {/* Setup status for both required connectors. A previous Shopify app
            installation does not replace this project's destination
            authorization, so each side reports its own live state. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ConnectorStatusCard
            title="WordPress source"
            connector="Migration Master Connector plugin"
            checking={detected === null}
            ready={detected?.reachable === true}
            pendingLabel={
              detected === null
                ? "Checking..."
                : "Waiting for the plugin to activate"
            }
            readyLabel={
              detected?.wooCommerce === false
                ? "Connected — no WooCommerce found"
                : "Connected"
            }
            action={
              <a
                href={connectorInfo.downloadUrl}
                download
                className="inline-flex items-center gap-1.5 rounded-sm bg-gray-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-gray-800"
              >
                <Download className="h-3.5 w-3.5" />
                Download WordPress plugin
              </a>
            }
          />

          <ConnectorStatusCard
            title="Shopify destination"
            connector="Migration Master Shopify app"
            checking={shopifyDestination === null}
            ready={
              shopifyDestination?.connected === true &&
              shopifyDestination.channelProvisioned &&
              (shopifyDestination.missingScopes?.length ?? 0) === 0
            }
            pendingLabel={
              shopifyDestination === null
                ? "Checking..."
                : shopifyDestination.verificationFailed
                  ? "Unable to verify the Shopify app connection"
                  : (shopifyDestination?.missingScopes?.length ?? 0) > 0
                    ? "Additional Shopify permissions required"
                    : shopifyDestination?.reauthorizationRequired
                      ? "Shopify authorization expired — reconnect the app"
                      : shopifyDestination?.connected === true &&
                          !shopifyDestination.channelProvisioned
                        ? "Connection needs to be reprovisioned"
                        : shopifyDestination?.appInstalled === false
                          ? "Install and approve the Shopify app"
                          : shopifyDestination?.status === "PENDING"
                            ? "Waiting for Shopify approval"
                            : "Waiting for the app to be connected"
            }
            readyLabel="Connected"
            action={
              shopifyDestination?.connectUrl ? (
                <a
                  href={shopifyDestination.connectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-sm bg-gray-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-gray-800"
                >
                  {shopifyDestination.connected ||
                  shopifyDestination.reauthorizationRequired
                    ? "Reconnect Shopify app"
                    : "Install and connect Shopify app"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              ) : shopifyDestination?.reconnectUrl ? (
                <a
                  href={shopifyDestination.reconnectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-sm border border-amber-500/30 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 transition hover:bg-amber-100"
                >
                  Reconnect Shopify app
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              ) : null
            }
          />
        </div>

        {/* A merchant who guessed wrong about WooCommerce would otherwise be
            offered store resources their site cannot supply. */}
        {detected?.mismatch && (
          <p className="rounded-sm border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
            {detected.wooCommerce
              ? "WooCommerce is active on your site, so products, orders, customers and coupons are available."
              : "We could not find WooCommerce on your site, so store resources are not available. If it is installed but inactive, activate it and this page will update."}
          </p>
        )}

        <div className="rounded-sm border border-emerald-200 bg-emerald-50/60 p-6 shadow-xs space-y-4">
          <div className="rounded-sm border border-emerald-200 bg-white p-3">
            <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-500">
              Project
            </p>
            <p className="mt-1 text-sm font-medium text-gray-900 break-all">
              {connectorInfo.projectName}
            </p>
          </div>

          <div className="space-y-2 text-xs leading-relaxed text-gray-700">
            <p>
              1. Download the WordPress Connector plugin and upload it in
              WordPress under Plugins {">"} Add New {">"} Upload Plugin, then
              activate it.
            </p>
            <p>
              2. The plugin is already configured for this project, so it
              connects automatically as soon as you activate it — there is
              nothing to paste or set up.
            </p>
            <p>
              3. Connect the Migration Master Shopify app using the button
              above. If the app was installed for an earlier migration, Shopify
              may only ask you to approve access for this project.
            </p>
            <p>
              4. Your migration is ready when both the WordPress source and
              Shopify destination show as connected. If the plugin does not
              connect, open Settings {">"} Migration Master Connector to retry
              and see the error.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <p className="flex-1 text-xs leading-relaxed text-gray-600">
              Both connectors are required. You can complete them in either
              order, and this page updates as each one connects.
            </p>

            <button
              type="button"
              onClick={() =>
                router.push(
                  `/dashboard/${encodeURIComponent(connectorInfo.projectName)}/wp-to-shopify`,
                )
              }
              className="shrink-0 rounded-sm bg-primary/90 px-4 py-2 text-sm font-medium text-white transition hover:bg-primary"
            >
              Open dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      {/* Step 1: which direction? */}
      {step === "direction" && (
        <>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-gray-900">
              What are you moving?
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              This decides what you need to set up, so we only ask you for the
              parts that apply.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DirectionCard
              onClick={() => {
                setDirection("shopify_to_wp");
                setStep("setup");
              }}
              from={<Logo src="/images/shopify-logo.png" alt="Shopify" />}
              to={<Logo src="/images/wordpress-logo.png" alt="WordPress" />}
              title="Shopify to WordPress"
              blurb="Export your store to a WXR file and import it into WordPress. No WordPress Connector plugin required."
              needs="The Migration Master Shopify app only"
            />
            <DirectionCard
              onClick={() => {
                setDirection("wp_to_shopify");
                setStep("woocommerce");
              }}
              from={<Logo src="/images/wordpress-logo.png" alt="WordPress" />}
              to={<Logo src="/images/shopify-logo.png" alt="Shopify" />}
              title="WordPress to Shopify"
              blurb="Import your content and catalog straight into Shopify, without a CSV round-trip."
              needs="A WordPress Connector plugin and the Shopify app"
            />
          </div>
        </>
      )}

      {/* Step 2: does the site run WooCommerce? */}
      {step === "woocommerce" && (
        <StepShell
          onBack={() => setStep("direction")}
          title="Do you use WooCommerce?"
          subtitle="This decides whether we can bring across your products, orders, customers and coupons."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ChoiceCard
              onClick={() => {
                setHasWooCommerce(true);
                setResources(defaultResources(true));
                setStep("resources");
              }}
              title="Yes, we use WooCommerce"
              blurb="Products, orders, customers and coupons are available."
            />
            <ChoiceCard
              onClick={() => {
                setHasWooCommerce(false);
                setResources(defaultResources(false));
                setStep("resources");
              }}
              title="No WooCommerce"
              blurb="Posts, pages, media and categories are available."
            />
          </div>
        </StepShell>
      )}

      {/* Step 3: what should move? */}
      {step === "resources" && (
        <StepShell
          onBack={() => setStep("woocommerce")}
          title="What should we move?"
          subtitle="Pick what you want. You can change this later."
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {offeredResources.map((resource) => {
              const active = resources.includes(resource);
              return (
                <button
                  key={resource}
                  type="button"
                  onClick={() => toggleResource(resource)}
                  aria-pressed={active}
                  className={`flex items-center justify-between gap-2 rounded-sm border px-3 py-2.5 text-left text-xs font-medium transition ${
                    active
                      ? "border-gray-900 bg-gray-900 text-white"
                      : "border-gray-200 bg-white text-gray-700 hover:border-gray-400"
                  }`}
                >
                  <span>{RESOURCE_LABELS[resource]}</span>
                  {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setResources(offeredResources)}
              disabled={resources.length === offeredResources.length}
              className="text-xs font-medium text-gray-500 transition hover:text-gray-900 disabled:opacity-40"
            >
              {resources.length === offeredResources.length
                ? "Everything selected"
                : "Select everything"}
            </button>
            <button
              type="button"
              onClick={() => setStep("setup")}
              className="inline-flex items-center gap-1.5 rounded-sm bg-primary/90 px-4 py-2 text-sm font-medium text-white transition hover:bg-gray-800"
            >
              Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </StepShell>
      )}
      {/* Step 4: requirements checklist + connection */}
      {step === "setup" && (
        <StepShell
          onBack={() => setStep(isWordPressSource ? "resources" : "direction")}
          title={
            isWordPressSource ? "Connect your stores" : "Connect your stores"
          }
          subtitle="Here is everything this migration needs from you."
        >
          <RequirementChecklist requirements={requirements} />

          {blocked && (
            <p className="rounded-sm border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
              You selected store resources, but this site has no WooCommerce. Go
              back and either pick different content, or confirm WooCommerce is
              installed.
            </p>
          )}

          {isWordPressSource ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  id="sourceIdentifier"
                  label="WordPress Site Address"
                  placeholder="https://source-site.com"
                  value={sourceIdentifier}
                  onChange={setSourceIdentifier}
                />
                <Field
                  id="destinationIdentifier"
                  label="Shopify Store Address"
                  placeholder="my-store.myshopify.com"
                  value={destinationIdentifier}
                  onChange={setDestinationIdentifier}
                />
              </div>

              {error && (
                <p className="text-xs font-medium text-red-600">{error}</p>
              )}

              <button
                type="button"
                onClick={createPresetProject}
                disabled={isCreatingPreset || blocked}
                className="flex w-full items-center justify-center gap-2 rounded-sm bg-primary/90 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
              >
                <span>
                  {isCreatingPreset
                    ? "Setting up..."
                    : "Create project and get connectors"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <Field
                id="shopDomain"
                label="Shopify Store Domain"
                placeholder="your-store.myshopify.com"
                value={shopDomain}
                onChange={setShopDomain}
                onKeyDown={(e) => {
                  if (e.key === "Enter") connectShopify();
                }}
                disabled={isConnecting}
              />

              {error && (
                <p className="text-xs font-medium text-red-600">{error}</p>
              )}

              <button
                type="button"
                onClick={connectShopify}
                disabled={isConnecting}
                className="flex w-full items-center justify-center gap-2 rounded-sm bg-primary/90 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-50"
              >
                <span>
                  {isConnecting
                    ? "Redirecting to Shopify..."
                    : "Connect Shopify app"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </StepShell>
      )}
    </div>
  );
}

/* --- Presentational pieces ------------------------------------------- */

function ConnectorStatusCard({
  title,
  connector,
  checking,
  ready,
  pendingLabel,
  readyLabel,
  action,
}: {
  title: string;
  connector: string;
  checking: boolean;
  ready: boolean;
  pendingLabel: string;
  readyLabel: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-sm border px-4 py-3 ${
        ready
          ? "border-emerald-200 bg-emerald-50"
          : "border-amber-200 bg-amber-50"
      }`}
    >
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {title}
      </p>
      <p className="mt-1 text-xs font-medium text-gray-900">{connector}</p>
      <p
        className={`mt-2 flex items-center gap-1.5 text-xs font-medium ${
          ready ? "text-emerald-800" : "text-amber-800"
        }`}
      >
        {ready ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        ) : checking ? (
          <ArrowRight className="h-3.5 w-3.5 shrink-0 animate-pulse" />
        ) : (
          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
        )}
        {ready ? readyLabel : pendingLabel}
      </p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Resources selected by default, matching the choices shown to the merchant. */
function defaultResources(hasWooCommerce: boolean): WordPressResource[] {
  return availableResources(hasWooCommerce).filter(
    (resource) => resource !== "media",
  );
}

function Logo({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-50 p-1.5 border border-gray-100">
      <Image
        src={src}
        alt={alt}
        width={24}
        height={24}
        className="object-contain"
      />
    </div>
  );
}

/** Shared frame for steps 2-4: back link, heading, and the white card. */
function StepShell({
  onBack,
  title,
  subtitle,
  children,
}: {
  onBack: () => void;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="max-w-xl space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 transition hover:text-gray-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back
      </button>

      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-gray-900 text-white">
          <ShoppingBag className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <p className="text-xs text-gray-500">{subtitle}</p>
        </div>
      </div>

      <div className="rounded-sm border border-gray-200 bg-white p-6 shadow-xs space-y-4">
        {children}
      </div>
    </div>
  );
}

function DirectionCard({
  onClick,
  from,
  to,
  title,
  blurb,
  needs,
}: {
  onClick: () => void;
  from: React.ReactNode;
  to: React.ReactNode;
  title: string;
  blurb: string;
  needs: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col justify-between rounded-sm border border-gray-200 bg-white p-6 text-left shadow-xs transition-all duration-200 hover:border-gray-900 hover:shadow-md cursor-pointer"
    >
      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {from}
            <ArrowRight className="h-4 w-4 text-gray-400" />
            {to}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="h-3 w-3 text-emerald-500" />
            Available
          </span>
        </div>

        <h3 className="mt-4 text-base font-semibold text-gray-900">{title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">{blurb}</p>
      </div>

      <div className="mt-6 flex items-center justify-between gap-3 border-t border-gray-100 pt-4 text-xs font-medium text-gray-900">
        <span className="text-gray-500">{needs}</span>
        <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1" />
      </div>
    </button>
  );
}
function ChoiceCard({
  onClick,
  title,
  blurb,
}: {
  onClick: () => void;
  title: string;
  blurb: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-sm border border-gray-200 bg-white p-4 text-left transition hover:border-gray-900 hover:shadow-sm"
    >
      <span className="block text-sm font-medium text-gray-900">{title}</span>
      <span className="mt-1 block text-xs leading-relaxed text-gray-500">
        {blurb}
      </span>
    </button>
  );
}

/**
 * Renders the derived requirements, marking the ones that do not apply so the
 * merchant can see why a step was skipped rather than wondering if it is hidden.
 */
function RequirementChecklist({
  requirements,
}: {
  requirements: SetupRequirement[];
}) {
  return (
    <ul className="space-y-2">
      {requirements.map((requirement) => (
        <li
          key={requirement.id}
          className={`flex items-start gap-2.5 rounded-sm border px-3 py-2.5 ${
            requirement.needed
              ? "border-gray-200 bg-gray-50/80"
              : "border-gray-100 bg-white"
          }`}
        >
          {requirement.needed ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <CircleSlash className="mt-0.5 h-4 w-4 shrink-0 text-gray-300" />
          )}
          <div className="min-w-0">
            <p
              className={`text-xs font-medium ${
                requirement.needed ? "text-gray-900" : "text-gray-400"
              }`}
            >
              {requirement.label}
              {!requirement.needed && " — not needed"}
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-gray-500">
              {requirement.detail}
              {requirement.onlyBecause && (
                <span className="block text-amber-600">
                  Note: {requirement.onlyBecause}.
                </span>
              )}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Field({
  id,
  label,
  placeholder,
  value,
  onChange,
  onKeyDown,
  disabled,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-xs font-medium text-gray-700"
      >
        {label}
      </label>
      <input
        id={id}
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        className="w-full rounded-sm bg-primary/80 px-3 py-2 text-sm text-primary-foreground outline-none transition focus:border-gray-900 focus:ring-1 focus:ring-gray-900 disabled:opacity-50"
      />
    </div>
  );
}

/** Hostname without scheme or trailing slash, used as the project name. */
function normalizeHostname(value: string) {
  if (!value) return "";

  try {
    const normalized = value.match(/^https?:\/\//i)
      ? new URL(value)
      : new URL(`https://${value}`);
    return normalized.hostname.replace(/\/$/, "");
  } catch {
    return value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  }
}
