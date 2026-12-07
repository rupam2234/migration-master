/**
 * Checks the setup-requirement derivation.
 *
 * These rules decide which plugin and which resources a merchant is told they
 * need, and a wrong answer sends them through setup for data their site cannot
 * supply — or hides something they do have. The derivation is pure, so it is
 * asserted here rather than only exercised by hand.
 *
 * The module under test is TypeScript and is loaded through tsx, which is run
 * via npx rather than registered directly: it is a devDependency and may not be
 * on disk in every checkout. The rules are deliberately NOT duplicated below,
 * since a copy could pass while the shipped module did something else — the
 * exact failure this check exists to prevent.
 *
 * Run with: npm run check:setup  (from the repo root)
 */

const { availableResources, requirementsFor, isSetupReady } =
  await import("../src/lib/setup-requirements.ts");

const failures = [];

function check(label, condition, detail) {
  if (condition) return;
  failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
}

function needed(answers) {
  return requirementsFor(answers)
    .filter((r) => r.needed)
    .map((r) => r.id);
}

function skipped(answers) {
  return requirementsFor(answers)
    .filter((r) => !r.needed)
    .map((r) => r.id);
}

// Shopify -> WordPress produces a WXR file, so neither the plugin nor
// WooCommerce is involved. Asking for a plugin here is the whole problem this
// questionnaire was built to solve.
{
  const a = {
    direction: "shopify_to_wp",
    hasWooCommerce: false,
    resources: [],
  };
  check(
    "shopify->wp needs only the Shopify app",
    JSON.stringify(needed(a)) === JSON.stringify(["shopify-app"]),
    `got ${needed(a)}`,
  );
  check("shopify->wp skips the plugin", skipped(a).includes("wp-plugin"));
  check("shopify->wp skips WooCommerce", skipped(a).includes("woocommerce"));
}

// WooCommerce is required only when a store resource was actually selected.
{
  const withWoo = {
    direction: "wp_to_shopify",
    hasWooCommerce: true,
    resources: [],
  };
  check(
    "wp->shopify with Woo, all selected",
    needed(withWoo).includes("woocommerce"),
  );

  const noWoo = {
    direction: "wp_to_shopify",
    hasWooCommerce: false,
    resources: [],
  };
  check(
    "wp->shopify without Woo does not require it",
    !needed(noWoo).includes("woocommerce"),
  );

  const postsOnly = {
    direction: "wp_to_shopify",
    hasWooCommerce: true,
    resources: ["posts"],
  };
  check(
    "non-store resources do not pull in WooCommerce",
    !needed(postsOnly).includes("woocommerce"),
  );
}

// Contradiction: store resources selected on a site without WooCommerce. The
// requirement must still be flagged, with an explanation.
{
  const a = {
    direction: "wp_to_shopify",
    hasWooCommerce: false,
    resources: ["products"],
  };
  check(
    "contradiction still flags WooCommerce",
    needed(a).includes("woocommerce"),
  );

  const note = requirementsFor(a).find(
    (r) => r.id === "woocommerce",
  )?.onlyBecause;
  check(
    "contradiction explains itself",
    typeof note === "string" && note.length > 0,
  );
}

// Store resources must never be offered when WooCommerce is absent, because
// the plugin's endpoints for them do not exist.
{
  const WOO = ["products", "orders", "customers", "coupons"];
  const without = availableResources(false);
  check(
    "store resources hidden without WooCommerce",
    !without.some((r) => WOO.includes(r)),
    `got ${without}`,
  );
  check(
    "content resources always offered",
    ["posts", "pages", "media", "categories"].every((r) => without.includes(r)),
    `got ${without}`,
  );
  check(
    "WooCommerce adds the store resources",
    WOO.every((r) => availableResources(true).includes(r)),
  );
}

// Readiness must block exactly one case: the contradiction above.
{
  check(
    "shopify->wp always ready",
    isSetupReady({
      direction: "shopify_to_wp",
      hasWooCommerce: false,
      resources: [],
    }),
  );
  check(
    "wp without Woo, content only, ready",
    isSetupReady({
      direction: "wp_to_shopify",
      hasWooCommerce: false,
      resources: ["posts"],
    }),
  );
  check(
    "wp with Woo always ready",
    isSetupReady({
      direction: "wp_to_shopify",
      hasWooCommerce: true,
      resources: [],
    }),
  );
  check(
    "wp without Woo but products selected is blocked",
    !isSetupReady({
      direction: "wp_to_shopify",
      hasWooCommerce: false,
      resources: ["products"],
    }),
    "a merchant would otherwise be sent after data the site cannot supply",
  );
}

if (failures.length) {
  console.error("setup-requirement checks FAILED:\n");
  failures.forEach((f) => console.error(`  - ${f}`));
  process.exit(1);
}

console.log("setup-requirement checks passed");
