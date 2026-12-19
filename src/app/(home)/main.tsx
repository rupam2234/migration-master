"use client";

import { useMemo, useState } from "react";
import {
  Image as ImageIcon,
  FileText,
  Layers,
  Tag,
  ArrowRight,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  Package,
  Circle,
  ShieldCheck,
  Database,
  FileCheck,
  ShoppingCart,
  Users,
  User,
  Ticket,
} from "lucide-react";
import styles from "./style.module.css";

import { Container, Footer, Header } from "@/components";
import { calculateTieredPrice, TIERED_PRICING } from "@/lib/pricing/tiered";

const PLATFORMS = [
  { id: "shopify", name: "Shopify" },
  { id: "wordpress", name: "WordPress" },
  // { id: "wix", name: "Wix" },
];

const features = [
  "Quick API authentication with your store",
  "Chunked import file for your platform's native importer",
  "Itemized manifest before you pay",
  "You keep the files, re-import when needed",
];

const ROUTES = [
  { from: "shopify", to: "wordpress", live: true },
  { from: "wordpress", to: "shopify", live: true },
  { from: "wix", to: "wordpress", live: false },
];

const TIERS = [
  {
    name: "Tier 1",
    range: "1–500 items",
    rate: TIERED_PRICING.tier1Rate,
    minimum: 1,
    icon: Package,
    blurb: "Base rate",
    features,
  },
  {
    name: "Tier 2",
    range: "501–5,000 items",
    rate: TIERED_PRICING.tier2Rate,
    minimum: 501,
    icon: Package,
    blurb: "Mid‑volume discount",
    features,
  },
  {
    name: "Tier 3",
    range: "5,001+ items",
    rate: TIERED_PRICING.tier3Rate,
    minimum: 5001,
    icon: Package,
    blurb: "High‑volume discount",
    features,
  },
];

const MANIFEST_ROWS = [
  { label: "Products", count: "312", icon: Package },
  { label: "Customers", count: "210", icon: User },
  { label: "Orders", count: "1,204", icon: ShoppingCart },
  { label: "Coupons", count: "10", icon: Ticket },
  // { label: "Images", count: "4,231", icon: ImageIcon },
  { label: "Articles", count: "86", icon: FileText },
  { label: "Pages", count: "12", icon: Layers },
  { label: "Categories", count: "5", icon: Tag },
];

// const STEPS = [
//   {
//     n: "01",
//     title: "Connect your store",
//     body: "Point us at your store, or upload an export. Nothing is moved yet.",
//   },
//   {
//     n: "02",
//     title: "Preview your export",
//     body: "See exactly how many images, posts, pages, and categories will move — before you pay for anything.",
//   },
//   {
//     n: "03",
//     title: "Export",
//     body: "We generate import-ready files, split into chunks sized for your host so large catalogs don't time out on import.",
//   },
//   {
//     n: "04",
//     title: "Import",
//     body: "Drop the files into your new platform's importer, in order. Your content arrives with categories and media already attached.",
//   },
// ];

const WHAT_MOVES = [
  {
    icon: Package,
    title: "Products",
    body: "Titles, descriptions, prices, stock, and images, mapped to your destination platform's product fields on import.",
  },
  {
    icon: ShoppingCart,
    title: "Orders",
    body: "Order history, line items, and customer details, so past sales aren't stranded on your old platform.",
  },
  {
    icon: Users,
    title: "Customers",
    body: "Names, emails, addresses, and order history carried over, so returning customers are recognized from day one.",
  },
  {
    icon: Ticket,
    title: "Coupons",
    body: "Coupon codes with their current metadata, carried over from your source store.",
  },
  {
    icon: ImageIcon,
    title: "Media library",
    body: "Every image, with its original filename and alt text carried over so nothing in your library shows up blank.",
  },
  {
    icon: FileText,
    title: "Blog posts",
    body: "Articles keep their author, publish date, and full HTML body, linked back to the right category.",
  },
  {
    icon: Layers,
    title: "Pages",
    body: "Static pages move with their original slugs intact, so old links keep working.",
  },
  {
    icon: Tag,
    title: "Categories",
    body: "Collections and other groupings on your source platform map to categories on the new one, matched by slug so posts file into the right place automatically.",
  },
];

const FAQS = [
  {
    q: "How do I migrate my store's content to another platform?",
    a: "You connect your store, then fetch whichever content types you need — Products, Orders, Pages, Blogs, Articles, or Images — from separate cards on the dashboard. Review the itemized manifest for each, then export. You import the resulting files through your destination platform's native import tool.",
  },
  {
    q: "Will I lose my SEO rankings when I migrate?",
    a: "Migrating content correctly is most of the battle: keeping original page and post slugs, preserving alt text on images, and mapping categories cleanly all help search engines recognize the moved content. You'll still want to set up redirects from old URLs to their new equivalents if the URL structure changes.",
  },
  {
    q: "What file format does my new platform need?",
    a: "It depends on the destination — for example, WordPress's built-in importer reads a WXR (WordPress eXtended RSS) file. Rather than copying content by hand, we package your export into the format your destination platform's native importer expects, so everything comes in through its normal import screen.",
  },
  {
    q: "Can I migrate just my blog and keep my store where it is?",
    a: "Yes. Many stores keep checkout on their current platform and move only the content side — blog, pages, and media library — over. You only pay for the items you actually export.",
  },
  {
    q: "How long does a migration take?",
    a: "Generating the export files is typically fast, even for large catalogs, since the work is mostly automated. The import itself depends on your new host's limits, which is why large exports are split into smaller chunked files rather than one giant one.",
  },
  {
    q: "Do you migrate products and orders too?",
    a: "Yes. Products export with titles, descriptions, prices, stock, and images; orders export with order history, line items, and customer details. Both come through as import-ready files for your destination platform, so they land alongside your pages and blog content in one pass.",
  },
  {
    q: "Do I need a separate CSV importer for products?",
    a: "No — for WordPress destinations, skip the WooCommerce products (CSV) option and use the WordPress importer under Tools → Import instead; it reads the files we generate and handles pages, blogs, products, and orders in the same pass. Other destination platforms use their own native importer the same way.",
  },
  {
    q: "Which platforms are supported?",
    a: "Shopify to WordPress and WordPress to Shopify are both live. Other routes — Wix, WooCommerce as a source, and BigCommerce — are in progress. If you need one that isn't live yet, email support and we'll let you know when it ships.",
  },
];

const NAV_ITEMS = [
  { link: "/blog", title: "Guides" },
  { link: "#how-it-works", title: "How it works" },
  { link: "#what-moves", title: "What moves" },
  { link: "#pricing", title: "Pricing" },
  { link: "#faq", title: "FAQ" },
];

const TRUST = [
  {
    icon: ShieldCheck,
    title: "Secure pipeline to transfer data",
    body: "Connect securely with required permissions, generate your export, then disconnect.",
  },
  {
    icon: FileCheck,
    title: "Review Your Data Before Migration",
    body: "See exactly what will be migrated with a detailed, itemized manifest before you purchase your migration.",
  },
  {
    icon: Database,
    title: "Uses your destination platform's native importer",
    body: "Outputs standard import files — like WXR for WordPress — that import through your new platform without proprietary plugins or lock-in.",
  },
  {
    icon: CheckCircle2,
    title: "Keeps your content intact",
    body: "Images, categories, slugs, and metadata stay linked so your content arrives ready to use.",
  },
];

function routeIsLive(from: string, to: string) {
  return ROUTES.some((r) => r.from === from && r.to === to && r.live);
}

export default function Main() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [itemCount, setItemCount] = useState(0);
  const [fromId, setFromId] = useState("shopify");
  const [toId, setToId] = useState("wordpress");
  const [processDirection, setProcessDirection] = useState<
    "wp_to_shopify" | "shopify_to_wp"
  >("wp_to_shopify");

  const isLive = routeIsLive(fromId, toId);
  const estimate = useMemo(() => calculateTieredPrice(itemCount), [itemCount]);
  const fromName = PLATFORMS.find((p) => p.id === fromId)?.name ?? fromId;
  const toName = PLATFORMS.find((p) => p.id === toId)?.name ?? toId;

  const swapPlatforms = () => {
    setFromId(toId);
    setToId(fromId);
  };

  const processButtons: {
    title: string;
    direction: typeof processDirection;
  }[] = [
    { title: "WordPress to Shopify", direction: "wp_to_shopify" },
    { title: "Shopify to WordPress", direction: "shopify_to_wp" },
  ];

  return (
    <div className={styles["mm-root"]}>
      <Header nav items={NAV_ITEMS} />

      <Container>
        <section className={`${styles["mm-shell"]} ${styles["mm-hero"]}`}>
          <div>
            {/* <p className={styles["mm-eyebrow"]}>
              Website & store migration, itemized
            </p> */}
            <h1 className={`${styles["mm-display"]} ${styles["mm-h1"]}`}>
              Move your store between{" "}
              <span className={styles["mm-accent"]}>
                Shopify and WooCommerce
              </span>{" "}
              with less manual work
            </h1>
            <p className={styles["mm-sub"]}>
              Prepare your store data for migration in either direction. Move
              products, orders, customers, pages, blogs, images and collections
              with a more organised workflow.
            </p>

            <p className={styles["mm-eyebrow"]} style={{ marginBottom: 8 }}>
              Available migrations
            </p>
            <div className={styles["mm-route-picker"]}>
              <select
                className={styles["mm-route-select"]}
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                aria-label="Migrate from"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={styles["mm-route-swap"]}
                onClick={swapPlatforms}
                aria-label="Swap platforms"
              >
                <ArrowLeftRight size={15} />
              </button>
              <select
                className={styles["mm-route-select"]}
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                aria-label="Migrate to"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              {isLive ? (
                <span className={styles["mm-route-status-live"]}>
                  <CheckCircle2 size={13} /> Live
                </span>
              ) : (
                <span className={styles["mm-route-status-soon"]}>
                  <Circle size={9} /> Coming soon
                </span>
              )}
            </div>

            <div className={styles["mm-hero-ctas"]}>
              <a
                className={`${styles["mm-btn"]} ${styles["mm-btn-primary"]}`}
                href="/auth/sign-in"
              >
                Start your migration <ArrowRight size={15} />
              </a>
              <a
                className={`${styles["mm-btn"]} ${styles["mm-btn-outline"]}`}
                href="#how-it-works"
              >
                See how it works
              </a>
            </div>

            <div className={styles["mm-chip-row"]}>
              <span className={styles["mm-chip"]}>
                <CheckCircle2 size={13} /> Takes only few minutes
              </span>
              <span className={styles["mm-chip"]}>
                <CheckCircle2 size={13} /> Chunked for safe import
              </span>
              <span className={styles["mm-chip"]}>
                <CheckCircle2 size={13} /> Images keep alt text
              </span>
            </div>
          </div>

          <div className={styles["mm-browser-wrap"]}>
            <div className={styles["mm-browser"]}>
              <div className={styles["mm-browser-chrome"]}>
                <span className={styles["mm-browser-dot"]} />
                <span className={styles["mm-browser-dot"]} />
                <span className={styles["mm-browser-dot"]} />
                <div className={styles["mm-browser-address"]}>
                  migrationmaster.online/dashboard
                </div>
              </div>
              <div className={styles["mm-browser-body"]}>
                <div className={styles["mm-browser-titlebar"]}>
                  <span>Export &nbsp;·&nbsp; No. 00417</span>
                  <span className={styles["mm-browser-status"]}>
                    Cleared for import
                  </span>
                </div>
                <div className={styles["mm-route"]}>
                  <span className={styles["mm-port"]}>{fromName}</span>
                  <span
                    className={styles["mm-route-line"]}
                    aria-hidden="true"
                  />
                  <span className={styles["mm-port"]}>{toName}</span>
                </div>
                {MANIFEST_ROWS.map((row) => {
                  const Icon = row.icon;
                  return (
                    <div className={styles["mm-row"]} key={row.label}>
                      <span className={styles["mm-row-left"]}>
                        <Icon size={16} />
                        {row.label}
                      </span>
                      <span className={styles["mm-row-count"]}>
                        {row.count} items
                        <span className={styles["mm-packed"]}>✓ packed</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section
          className={`${styles["mm-section"]} ${styles["mm-section-alt"]}`}
        >
          <div className={styles["mm-shell"]}>
            <div className="flex items-center justify-between">
              <h2 className={`${styles["mm-display"]} ${styles["mm-h2"]}`}>
                Built for reliable migrations
              </h2>
            </div>

            <p className={styles["mm-section-lede"]}>
              Migration is about preserving the structure of your store, and the
              cleaner this foundation is, the easier it becomes to optimize your
              store on your new platform, maintain search rankings, and preserve
              long-term growth goals.
            </p>

            <div className={styles["mm-grid-4"]}>
              {TRUST.map((item) => {
                const Icon = item.icon;

                return (
                  <div className={styles["mm-card"]} key={item.title}>
                    <div className={styles["mm-card-icon"]}>
                      <Icon size={18} />
                    </div>

                    <div className={styles["mm-card-title"]}>{item.title}</div>

                    <div className={styles["mm-card-body"]}>{item.body}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          className={`${styles["mm-section"]} ${styles["mm-section-alt"]}`}
        >
          <div className={styles["mm-shell"]}>
            <div className="flex flex-col gap-4">
              <div className="relative max-w-xl mx-auto group">
                <div />
                <div className="relative flex items-center justify-center gap-5">
                  {processButtons.map((item, index) => (
                    <button
                      key={index}
                      onClick={() => setProcessDirection(item.direction)}
                      className={` ${processDirection === item.direction ? "bg-primary/60" : "bg-primary/80"} hover:bg-primary/60 px-4 py-1 rounded-2xl text-primary-foreground`}
                    >
                      {item.title}
                    </button>
                  ))}
                </div>
              </div>
              <img
                src={
                  processDirection === "wp_to_shopify"
                    ? "/images/wordpress-to-shopify.png"
                    : "/images/shopify-to-wordpress.png"
                }
                alt={
                  processDirection === "wp_to_shopify"
                    ? "WordPress to Shopify migration steps"
                    : "Shopify to WordPress migration steps"
                }
                className="rounded-lg"
                loading="lazy"
              />
              <div className="flex  justify-center gap-1 mt-3">
                {["wp_to_shopify", "shopify_to_wp"].map((key) => (
                  <div
                    key={key}
                    className={`w-2 h-2 rounded-full transition-all duration-300 ${
                      processDirection === key ? "bg-primary" : "bg-primary/20"
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="what-moves" className={styles["mm-section"]}>
          <div className={styles["mm-shell"]}>
            <div className={styles["mm-kicker"]}>
              <span className={styles["mm-kicker-rule"]} />
              <span className={styles["mm-eyebrow"]}>Scope</span>
            </div>
            <h2 className={`${styles["mm-display"]} ${styles["mm-h2"]}`}>
              What moves between platforms
            </h2>
            <p className={styles["mm-section-lede"]}>
              Your store data is organized into structured, destination-ready
              files, designed to work with the platform&apos;s supported import
              process. Each file is prepared to make transferring your existing
              store information simpler, with less manual editing and re-entry.
            </p>
            <div className={styles["mm-grid-4"]}>
              {WHAT_MOVES.map((item) => {
                const Icon = item.icon;
                return (
                  <div className={styles["mm-card"]} key={item.title}>
                    <div className={styles["mm-card-icon"]}>
                      <Icon size={18} />
                    </div>
                    <div className={styles["mm-card-title"]}>{item.title}</div>
                    <div className={styles["mm-card-body"]}>{item.body}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section
          id="pricing"
          className={`${styles["mm-section"]} ${styles["mm-section-alt"]}`}
        >
          <div className={styles["mm-shell"]}>
            <div className={styles["mm-kicker"]}>
              <span className={styles["mm-kicker-rule"]} />
              <span className={styles["mm-eyebrow"]}>Pricing</span>
            </div>
            <h2 className={`${styles["mm-display"]} ${styles["mm-h2"]}`}>
              Priced by the item
            </h2>
            <p className={styles["mm-section-lede"]}>
              A flat fee punishes a small blog and underprices large catalogs.
              So you pay per item exported and prepared for import — the rate
              drops as volume goes up.
            </p>

            <div className={styles["mm-tiers"]}>
              {TIERS.map((t) => {
                const Icon = t.icon;
                return (
                  <div className={styles["mm-tier"]} key={t.name}>
                    <div className={styles["mm-card-icon"]}>
                      <Icon size={18} />
                    </div>
                    <div className={styles["mm-tier-name"]}>{t.name}</div>
                    <div className={styles["mm-tier-range"]}>{t.range}</div>
                    <div className={styles["mm-tier-rate"]}>
                      <span className={styles["mm-tier-rate-num"]}>
                        ${t.rate.toFixed(2)}
                      </span>
                      <span className={styles["mm-tier-rate-unit"]}>
                        / item
                      </span>
                    </div>
                    <div className={styles["mm-tier-min"]}>
                      {t.minimum === 1
                        ? `Free import file generation until ${formatUSD(t.minimum)}`
                        : "No minimum"}
                    </div>
                    <div className={styles["mm-tier-blurb"]}>{t.blurb}</div>
                    <ul className={styles["mm-tier-features"]}>
                      {t.features.map((f) => (
                        <li key={f}>
                          <CheckCircle2 size={15} />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>

            <div className={styles["mm-calc"]}>
              <div>
                <div className={styles["mm-calc-label"]}>
                  Estimate your export
                </div>
                <div className={styles["mm-calc-count"]}>
                  {itemCount.toLocaleString()} items
                </div>
                <input
                  className={styles["mm-range"]}
                  type="range"
                  min={50}
                  max={20000}
                  step={50}
                  value={itemCount}
                  onChange={(e) => setItemCount(Number(e.target.value))}
                  aria-label="Number of items to export"
                />
              </div>
              <div className={styles["mm-calc-receipt"]}>
                <div className={styles["mm-receipt-row"]}>
                  <span>Tier</span>
                  <span className={styles["mm-mono"]}>
                    {itemCount <= 500
                      ? "Tier 1 (0‑500)"
                      : itemCount <= 5000
                        ? "Tier 2 (501‑5,000)"
                        : "Tier 3 (5,001+)"}
                  </span>
                </div>
                <div className={styles["mm-receipt-row"]}>
                  <span>Rate</span>
                  <span className={styles["mm-mono"]}>
                    $
                    {itemCount === 0
                      ? "0.00"
                      : (estimate / itemCount).toFixed(2)}{" "}
                    / item
                  </span>
                </div>
                <div className={styles["mm-receipt-total"]}>
                  <span>Estimated total</span>
                  <span>{formatUSD(Math.round(estimate))}</span>
                </div>
                <div className={styles["mm-receipt-tier"]}>
                  Final price confirmed after manifest review — no surprise
                  charges.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className={styles["mm-section"]}>
          <div className={styles["mm-shell"]}>
            <div className={styles["mm-kicker"]}>
              <span className={styles["mm-kicker-rule"]} />
              <span className={styles["mm-eyebrow"]}>FAQ</span>
            </div>
            <h2 className={`${styles["mm-display"]} ${styles["mm-h2"]}`}>
              Questions about moving your store
            </h2>
            <div className={styles["mm-faq"]}>
              {FAQS.map((item, i) => {
                const isOpen = openFaq === i;
                return (
                  <div className={styles["mm-faq-item"]} key={item.q}>
                    <button
                      className={styles["mm-faq-q"]}
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? null : i)}
                    >
                      {item.q}
                      <ChevronDown
                        size={18}
                        style={{
                          transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
                        }}
                      />
                    </button>
                    {isOpen && <p className={styles["mm-faq-a"]}>{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </Container>

      <Footer />
    </div>
  );
}

function formatUSD(n: number) {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}
