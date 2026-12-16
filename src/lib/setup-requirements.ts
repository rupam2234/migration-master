import {
  MMC_RESOURCES,
  WOO_RESOURCES,
  type WordPressResource,
} from "./sharedResources";

/**
 * What a merchant actually has to set up, derived from what they told us.
 *
 * The two directions are not symmetric, and that is the whole point of asking
 * first rather than showing one form:
 *
 *  - **Shopify -> WordPress** needs only the Shopify app. The result is a WXR
 *    file, which the merchant imports into WordPress through WordPress's own
 *    importer. A plugin would be dead weight here — and asking for one is the
 *    kind of thing that makes a migration feel like a chore.
 *  - **WordPress -> Shopify** needs the WordPress Connector plugin to *read*
 *    the source and the Shopify app to *write* the destination. WooCommerce is a further step,
 *    and only for the resources that live in the store rather than in WordPress.
 *
 * Both facts already exist in the codebase — `MMC_RESOURCES` and `WOO_RESOURCES`
 * split the WordPress side by where its data lives, and the dashboard routes
 * split the direction — so this derives the checklist rather than restating it.
 */
export type MigrationDirection = "shopify_to_wp" | "wp_to_shopify";

export type RequirementKind = "shopify-app" | "wp-plugin" | "woocommerce";

export type SetupRequirement = {
  id: string;
  kind: RequirementKind;
  /** Merchant-facing name of the thing they need. */
  label: string;
  /** What it is for, in one sentence. */
  detail: string;
  /** True when this direction plus their answers actually requires it. */
  needed: boolean;
  /**
   * Set when the requirement is only needed because a specific resource was
   * selected, so the checklist can explain itself rather than look arbitrary.
   */
  onlyBecause?: string;
};

/**
 * The resources a WordPress source can offer, split by where the data lives.
 *
 * WooCommerce resources are unavailable when the site has no WooCommerce: the
 * plugin's Woo endpoints 404 without it, so offering them would be offering a
 * broken flow.
 */
export function availableResources(
  hasWooCommerce: boolean,
): WordPressResource[] {
  return hasWooCommerce
    ? [...MMC_RESOURCES, ...WOO_RESOURCES]
    : [...MMC_RESOURCES];
}

export type SetupAnswers = {
  direction: MigrationDirection;
  /** Whether the WordPress site runs WooCommerce. Ignored for Shopify -> WP. */
  hasWooCommerce: boolean;
  /** Resources the merchant picked. Empty means "all available". */
  resources: WordPressResource[];
};

const RESOURCE_LABELS: Record<string, string> = {
  posts: "Blog posts",
  pages: "Pages",
  media: "Media library",
  categories: "Categories",
  products: "Products",
  orders: "Orders",
  customers: "Customers",
  coupons: "Coupons",
};

/** Resources the merchant selected, defaulting to everything on offer. */
export function selectedResources(answers: SetupAnswers): WordPressResource[] {
  if (answers.resources.length > 0) return answers.resources;
  return availableResources(
    answers.direction === "wp_to_shopify" && answers.hasWooCommerce,
  );
}

/**
 * The checklist for the given answers.
 *
 * Returned as data rather than rendered inline so the summary screen, the
 * dashboard and any future email all describe the same requirements.
 */
export function requirementsFor(answers: SetupAnswers): SetupRequirement[] {
  const { direction, hasWooCommerce } = answers;
  const selected = selectedResources(answers);
  const wantsWooResources = selected.some((resource) =>
    WOO_RESOURCES.includes(resource),
  );

  return [
    {
      id: "shopify-app",
      kind: "shopify-app",
      label: "Connect the Migration Master Shopify app",
      detail:
        direction === "shopify_to_wp"
          ? "Authorise Migration Master to read your Shopify store."
          : "Authorise Migration Master to write into your Shopify destination.",
      needed: true,
    },
    {
      id: "wp-plugin",
      kind: "wp-plugin",
      label: "Install the Migration Master Connector plugin",
      detail:
        direction === "shopify_to_wp"
          ? "Not needed — you get a WXR file you import in WordPress yourself."
          : "Gives Migration Master authenticated, read-only access to your WordPress source.",
      needed: direction === "wp_to_shopify",
    },
    {
      id: "woocommerce",
      kind: "woocommerce",
      label: "WooCommerce on your site",
      detail: "Needed for products, orders, customers and coupons.",
      needed: direction === "wp_to_shopify" && wantsWooResources,
      onlyBecause:
        direction === "wp_to_shopify" && !hasWooCommerce && wantsWooResources
          ? "you selected store resources but this site has no WooCommerce"
          : undefined,
    },
  ];
}

/**
 * True when the questionnaire can proceed to the connection step.
 *
 * The only blocked case is a contradiction: WooCommerce resources were selected
 * on a site that does not run WooCommerce. Those resources live in the store
 * rather than in WordPress, so the plugin cannot read them and the migration
 * would silently drop everything the merchant just asked for — worth stopping
 * to resolve instead of failing quietly later.
 */
export function isSetupReady(answers: SetupAnswers): boolean {
  if (answers.direction === "shopify_to_wp") return true;
  if (answers.hasWooCommerce) return true;

  const wanted = answers.resources.filter((resource) =>
    WOO_RESOURCES.includes(resource),
  );
  return wanted.length === 0;
}

export { RESOURCE_LABELS };
