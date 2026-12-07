import { unstable_cache } from "next/cache";
import {
  fetchWordPressPluginPage,
  getWordPressSourceConnection,
} from "@/lib/wordpress-connector";

/**
 * What a source WordPress site can actually do, as reported by the connector
 * plugin.
 *
 * `wooCommerce: null` means "unknown" — the plugin is not installed, not
 * reachable, or too old to answer. That is deliberately distinct from
 * `false`, because "we don't know yet" and "this site has no WooCommerce" lead
 * to different advice, and treating the first as the second would talk a
 * merchant out of store resources they genuinely have.
 */
export type DetectedCapabilities = {
  /** Whether the plugin answered at all. */
  reachable: boolean;
  wooCommerce: boolean | null;
  wpVersion?: string;
  phpVersion?: string;
  pluginVersion?: string;
  /** The merchant's answer disagreed with the site. */
  mismatch?: boolean;
};

type CapabilitiesPayload = {
  wordpressVersion?: string;
  phpVersion?: string;
  pluginVersion?: string;
  woocommerce?: { active?: boolean; version?: string | null };
};

/**
 * Reads the source site's real capabilities.
 *
 * The questionnaire has to ask whether the merchant uses WooCommerce, because
 * it must render advice before any connection exists. Once the plugin is
 * installed we can verify that answer rather than trust it — a merchant who
 * guessed wrong would otherwise be offered products/orders/customers/coupons
 * that their site cannot supply, and would only find out after connecting.
 */
export async function detectCapabilities(input: {
  userId: string;
  projectName: string;
  /** The merchant's stated answer, so a disagreement can be surfaced. */
  claimedWooCommerce?: boolean;
}): Promise<DetectedCapabilities> {
  const connection = await getWordPressSourceConnection({
    userId: input.userId,
    projectName: input.projectName,
  });

  // No connected source yet. Expected on the add-project screen before the
  // plugin is installed, so this is a normal state rather than a failure.
  if (!connection) {
    return { reachable: false, wooCommerce: null };
  }

  // A connected source already recorded WooCommerce presence at connect time,
  // read from the site itself. That is authoritative and free, so it answers
  // the question immediately; the probe below is only needed to confirm the
  // plugin is still reachable.
  const recorded = connection.wooCommerceActive;

  try {
    // Cached per connection: the add-project screen polls this while waiting for
    // the merchant to activate the plugin, and each poll would otherwise be a
    // round trip to their WordPress. Keyed by connection id so a re-saved
    // project cannot serve another site's capabilities. Five minutes is the
    // staleness window — installing WooCommerce on the source site can flip
    // these flags, and nothing revalidates the tag on that event.
    const load = unstable_cache(
      () =>
        fetchWordPressPluginPage({
          connection,
          path: "capabilities",
        }) as Promise<CapabilitiesPayload>,
      ["wp-capabilities", connection.id],
      { revalidate: 300, tags: [`wp-capabilities:${connection.id}`] },
    );

    const payload = await load();

    // Prefer the live probe: it can reflect a WooCommerce install that happened
    // after the plugin connected, which the recorded value cannot.
    const active = payload?.woocommerce?.active === true;

    return {
      reachable: true,
      wooCommerce: active,
      wpVersion: payload?.wordpressVersion,
      phpVersion: payload?.phpVersion,
      pluginVersion: payload?.pluginVersion,
      mismatch:
        input.claimedWooCommerce !== undefined &&
        input.claimedWooCommerce !== active,
    };
  } catch {
    // Installed but unreachable: token mismatch, firewall, or a plugin version
    // without this endpoint. The connect-time record still answers the
    // WooCommerce question, so it is used rather than reporting "unknown" for
    // something we already know. `reachable` stays false so the caller can tell
    // the plugin is not answering.
    return {
      reachable: false,
      wooCommerce: recorded ?? null,
      mismatch:
        recorded !== undefined &&
        input.claimedWooCommerce !== undefined &&
        input.claimedWooCommerce !== recorded,
    };
  }
}
