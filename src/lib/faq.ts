export const FAQS: { q: string; a: string }[] = [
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
    q: "Can I migrate my WooCommerce store to Shopify?",
    a: "Yes. WooCommerce stores run on WordPress, so the WordPress to Shopify route covers them: export your products, orders, customers, pages, and blog content from WordPress to Shopify, then import into Shopify's native importer.",
  },
  {
    q: "Do I need a separate CSV importer for products?",
    a: "No — for WordPress destinations, skip the WooCommerce products (CSV) option and use the WordPress importer under Tools → Import instead; it reads the files we generate and handles pages, blogs, products, and orders in the same pass. Other destination platforms use their own native importer the same way.",
  },
  {
    q: "Which platforms are supported?",
    a: "Shopify to WordPress and WordPress to Shopify are both live — which WooCommerce stores (WordPress) are covered by as well. Other routes — Wix, WooCommerce as a source, and BigCommerce — are in progress. If you need one that isn't live yet, email support and we'll let you know when it ships.",
  },
];
