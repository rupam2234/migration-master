import BlogArticle from "@/components/blog/blogArticle";
import BlogHeader from "@/components/blog/blogHeader";
import BlogStep from "@/components/blog/blogStep";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import Link from "next/link";
import { StepTypes } from "./type";

const IMG_DIR =
  "/images/blog/posts/how-to-migrate-shopify-products-to-wordpress";

export const meta = {
  slug: "how-to-migrate-shopify-products-to-wordpress",
  title: "How to Migrate Shopify Products to WooCommerce (Step-by-Step)",
  description:
    "Learn how to migrate Shopify products to WordPress with WooCommerce. Understand product mapping, variants, images, import methods, and post-migration checks.",
  author: "Migration Master Editorial Team",
};

const intro = (
  <>
    <p>
      Shopify and WooCommerce use different product-data structures. Moving a
      product catalogue involves more than transferring product names and prices
      — variants, images, inventory, categories, and metadata may also need
      attention.
    </p>
    <p className="mt-4">
      This guide explains the available migration methods, how to prepare and
      verify a Shopify-to-WooCommerce product move, and where Migration Master
      fits in the process.
    </p>
  </>
);

const quickAnswerSection = (
  <div className="rounded-xl border border-[#a23b2e]/20 bg-[#a23b2e]/[0.04] p-6 sm:p-8">
    <p className="text-xs font-semibold uppercase tracking-wide text-[#a23b2e] mb-2">
      Quick answer
    </p>
    <h2 className="text-xl sm:text-2xl font-semibold tracking-tight mb-4 text-gray-900">
      How do you migrate Shopify products to WooCommerce?
    </h2>
    <p className="leading-relaxed">
      The process is six steps: prepare your WordPress destination, export or
      extract the Shopify product information, map it to WooCommerce-compatible
      structures, generate or prepare the import files, import them using the
      supported importer, then verify products, variations, images, prices, and
      inventory.
    </p>
    <ol className="mt-4 list-decimal pl-6 space-y-2 text-neutral-800 leading-relaxed">
      <li>Prepare the destination WordPress website.</li>
      <li>Export or extract the Shopify product information.</li>
      <li>Map the source product data to WooCommerce-compatible structures.</li>
      <li>Generate or prepare the destination import files.</li>
      <li>Import the files using the appropriate supported importer.</li>
      <li>Verify products, variations, images, prices, and inventory.</li>
    </ol>
    <p className="mt-4 leading-relaxed">
      Migration Master can help prepare migration files, but the final import
      is performed on the destination WordPress / WooCommerce website. It does
      not automatically complete the entire website migration.
    </p>
  </div>
);

const steps: StepTypes[] = [
  {
    number: "01",
    title: "Prepare your destination WordPress website",
    image: `${IMG_DIR}/01-wordpress-destination.png`,
    alt: "WordPress/WooCommerce dashboard on the destination site",
    body: (
      <>
        <p>
          Before touching Shopify, confirm that WordPress and WooCommerce are
          installed and ready on the destination site. WooCommerce&apos;s setup
          checklist may still be showing — that&rsquo;s fine, as long as the
          Products, Payments, and Analytics menu items appear in the sidebar.
        </p>
        <p className="font-medium mt-4">Check before importing:</p>
        <ul className="list-disc pl-6 space-y-1 mt-2">
          <li>
            <strong>WooCommerce is active</strong>.
          </li>
          <li>
            Site Health isn&rsquo;t flagging anything that would block imports.
          </li>
          <li>
            You know which user account new imported content should be
            attributed to.
          </li>
          <li>You have administrator access and sufficient hosting storage.</li>
          <li>
            You&rsquo;re working on a staging environment or have a backup
            before importing.
          </li>
        </ul>
        <p className="mt-4">
          Product-data migration does not reproduce the Shopify theme, checkout,
          payment settings, shipping configuration, or installed apps. Those are
          separate from the product catalogue itself.
        </p>
      </>
    ),
  },
  {
    number: "02",
    title: "Connect your Shopify store",
    image: `${IMG_DIR}/02-connect-shopify-store.png`,
    alt: "Export Shopify Contents dashboard showing product, order, and page cards",
    body: (
      <>
        <p>
          Connect your Shopify store through Migration Master&rsquo;s supported
          connection workflow. You grant the permissions needed to read product
          data, then disconnect when done. No long-term credential storage is
          required.
        </p>
        <p className="mt-4">
          Read the full connection guide:{" "}
          <Link
            href={"/blog/how-to-connect-shopify-to-migration-master"}
            className="underline underline-offset-2 hover:text-orange-700"
          >
            How to connect Shopify to Migration Master
          </Link>
          .
        </p>
      </>
    ),
  },
  {
    number: "03",
    title: "Fetch and review Shopify products",
    image: `${IMG_DIR}/03-export-manifest-review.png`,
    alt: "Table of exported Shopify products with checkboxes for selecting which ones to migrate",
    body: (
      <p>
        When you select Fetch, Migration Master pulls your Shopify products and
        displays them in a searchable, sortable table. Review the records and
        check only the products you want to include in the export.
      </p>
    ),
  },
  {
    number: "04",
    title: "Confirm the export",
    image: `${IMG_DIR}/04-confirm-export-payment.png`,
    alt: "Confirm export dialog showing record count, coupon code field, and total cost",
    body: (
      <p>
        Confirm and pay to generate the package. Behind the scenes, the tool
        builds a <strong>WordPress eXtended RSS (WXR)</strong> file — the format
        WordPress&rsquo;s native importer expects.
      </p>
    ),
  },
  {
    number: "05",
    title: "Download the generated package",
    image: `${IMG_DIR}/05-download-wxr-package.png`,
    alt: "Windows File Explorer showing the downloaded WordPress import zip file",
    body: (
      <p>
        Extract the downloaded <code>.zip</code> — inside you&apos;ll find one
        or more <code>.xml</code> files ready to hand to WordPress.
      </p>
    ),
  },
  {
    number: "06",
    title: "Import into WordPress / WooCommerce",
    image: `${IMG_DIR}/06-wordpress-importer-list.png`,
    alt: "WordPress Import screen listing available importers, including WordPress and WooCommerce CSV",
    body: (
      <p>
        Use the <strong>WordPress</strong> importer (not WooCommerce CSV), which
        reads the WXR file generated by Migration Master.
      </p>
    ),
  },
  {
    number: "07",
    title: "Upload the WXR file",
    image: `${IMG_DIR}/07-upload-wxr-file.png`,
    alt: "WordPress importer file upload screen with Choose File button",
    body: (
      <p>
        Choose the <code>.xml</code> file, then click{" "}
        <strong>Upload file and import</strong>.
      </p>
    ),
  },
  {
    number: "08",
    title: "Complete the import settings",
    image: `${IMG_DIR}/08-assign-authors-attachments.png`,
    alt: "Import settings screen for assigning authors and enabling attachment downloads",
    body: (
      <p>
        Assign an author, enable{" "}
        <strong>Download and import file attachments</strong>, and leave URL
        rewriting checked. Then <strong>Submit</strong>.
      </p>
    ),
  },
  {
    number: "09",
    title: "Step 9: (Optional) Refine and re-export",
    image: `${IMG_DIR}/09-select-products-refined.png`,
    alt: "Export table with a refined, smaller selection of products checked",
    body: (
      <p>
        Go back to Migration Master, adjust your selection, and re-export just
        the records you need.
      </p>
    ),
  },
  {
    number: "10",
    title: "Verify imported products",
    image: `${IMG_DIR}/10-products-live-in-wordpress.png`,
    alt: "WooCommerce Products list showing successfully imported products with prices, stock, and categories",
    body: (
      <>
        <ul className="list-disc pl-6 space-y-2 mt-4">
          <li>Compare source and destination product counts.</li>
          <li>Open several simple products — check titles and descriptions.</li>
          <li>Test variable products and their options.</li>
          <li>Check product images and gallery order.</li>
          <li>Verify regular and sale prices.</li>
          <li>Check SKUs and stock status.</li>
          <li>Review product categories and tags.</li>
          <li>Check product slugs and set up redirects if needed.</li>
          <li>Review SEO titles and descriptions where supported.</li>
          <li>Add products to the cart and test the purchasing journey.</li>
        </ul>
        <p className="mt-4">
          A successful data import is not the same as a fully configured and
          tested WooCommerce store. Test a representative selection of simple
          and variable products before considering the migration complete.
        </p>
      </>
    ),
  },
];

export default function HowToMigrateShopifyProductsToWordPress() {
  return (
    <BlogArticle>
      <BlogHeader
        title={meta.title}
        description={meta.description}
        author={meta.author}
      />
      <div className="space-y-16">
        <div className="prose-lg text-neutral-800 leading-relaxed space-y-6">
          {intro}
        </div>
        {quickAnswerSection}

        <nav
          aria-label="Table of contents"
          className="rounded-xl border border-gray-200 bg-gray-50 p-6"
        >
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-3">
            In this guide
          </p>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <li>
              <a href="#product-information" className="text-[#a23b2e] hover:underline">
                What product information can be migrated?
              </a>
            </li>
            <li>
              <a href="#prepare" className="text-[#a23b2e] hover:underline">
                What to prepare before migrating
              </a>
            </li>
            <li>
              <a href="#differences" className="text-[#a23b2e] hover:underline">
                Shopify vs WooCommerce data differences
              </a>
            </li>
            <li>
              <a href="#methods" className="text-[#a23b2e] hover:underline">
                Three ways to migrate
              </a>
            </li>
            <li>
              <a href="#walkthrough" className="text-[#a23b2e] hover:underline">
                Migration Master walkthrough
              </a>
            </li>
            <li>
              <a href="#troubleshooting" className="text-[#a23b2e] hover:underline">
                Common problems &amp; troubleshooting
              </a>
            </li>
            <li>
              <a href="#checklist" className="text-[#a23b2e] hover:underline">
                Post-migration checklist
              </a>
            </li>
            <li>
              <a href="#faq" className="text-[#a23b2e] hover:underline">
                Frequently asked questions
              </a>
            </li>
          </ol>
        </nav>

        <section id="product-information" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            What product information can be migrated?
          </h2>
          <p className="mb-6 text-neutral-600 leading-relaxed">
            Migration Master extracts the following Shopify product data. Not
            every field has a direct WooCommerce equivalent — some may require
            mapping or manual adjustment after import.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            <Card>
              <CardHeader>
                <CardTitle>Product information</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Product title</li>
                  <li>Product description</li>
                  <li>Product status</li>
                  <li>Product type</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Pricing and inventory</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Regular price</li>
                  <li>Sale price</li>
                  <li>SKU</li>
                  <li>Inventory quantity</li>
                  <li>Stock status</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Product variations</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Size</li>
                  <li>Colour</li>
                  <li>Other variant options</li>
                  <li>Variant-specific pricing and SKUs</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Images and media</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Main product image</li>
                  <li>Additional product images</li>
                  <li>Image ordering</li>
                  <li>Alt text</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Organisation</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Product categories</li>
                  <li>Tags</li>
                  <li>Collections and their destination equivalents</li>
                </ul>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>SEO and metadata</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                  <li>Product slugs</li>
                  <li>Variant-level images</li>
                  <li>
                    Meta titles and descriptions, and custom fields — verify
                    support before migrating
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </section>

        <section id="prepare" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            What should you prepare before migrating?
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">Shopify store</h3>
              <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                <li>Working Shopify store access.</li>
                <li>Permission to access and export store data.</li>
                <li>An understanding of which products to migrate.</li>
                <li>A backup of important source information.</li>
              </ul>
            </div>
            <div className="space-y-4">
              <h3 className="text-lg font-semibold">WordPress destination</h3>
              <ul className="list-disc pl-6 space-y-2 text-sm text-neutral-700">
                <li>WordPress installed and accessible.</li>
                <li>WooCommerce installed and configured.</li>
                <li>Administrator access.</li>
                <li>Sufficient hosting storage and resources.</li>
                <li>A staging environment or backup before importing.</li>
              </ul>
            </div>
          </div>
          <div className="mt-6 rounded-lg border border-gray-200 bg-gray-50 p-4">
            <p className="text-sm text-gray-700 leading-relaxed">
              <strong>Note:</strong> Product-data migration does not
              automatically reproduce the Shopify theme, checkout, payment
              settings, shipping configuration, or every installed app. Those
              are separate from the product catalogue itself.
            </p>
          </div>
        </section>

        <section id="differences" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-4">
            Shopify vs WooCommerce — understanding product data differences
          </h2>
          <div className="overflow-x-auto mb-6">
            <table className="w-full text-left border-collapse border border-gray-200">
              <thead>
                <tr className="border-b border-gray-300 bg-gray-50">
                  <th className="px-4 py-3 font-semibold text-neutral-900">
                    Shopify concept
                  </th>
                  <th className="px-4 py-3 font-semibold text-neutral-900">
                    WooCommerce equivalent
                  </th>
                  <th className="px-4 py-3 font-semibold text-neutral-900">
                    What to check
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product</td>
                  <td className="px-4 py-3">Product</td>
                  <td className="px-4 py-3">Product type and status</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product variant</td>
                  <td className="px-4 py-3">Product variation</td>
                  <td className="px-4 py-3">Attributes and parent-child relationship</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product option</td>
                  <td className="px-4 py-3">Product attribute</td>
                  <td className="px-4 py-3">Attribute names and values</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Collection</td>
                  <td className="px-4 py-3">Product category or another grouping</td>
                  <td className="px-4 py-3">Destination organisation</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product tags</td>
                  <td className="px-4 py-3">Product tags</td>
                  <td className="px-4 py-3">Tag mapping</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">SKU</td>
                  <td className="px-4 py-3">SKU</td>
                  <td className="px-4 py-3">Uniqueness and consistency</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Inventory</td>
                  <td className="px-4 py-3">Stock quantity / status</td>
                  <td className="px-4 py-3">Stock-management settings</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product images</td>
                  <td className="px-4 py-3">Product gallery</td>
                  <td className="px-4 py-3">Image availability and ordering</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Product handle</td>
                  <td className="px-4 py-3">Product slug</td>
                  <td className="px-4 py-3">URL structure and redirects</td>
                </tr>
                <tr className="border-b border-gray-100 odd:bg-white even:bg-gray-50">
                  <td className="px-4 py-3 font-medium">Metafields</td>
                  <td className="px-4 py-3">Custom fields / meta</td>
                  <td className="px-4 py-3">Destination plugin or custom mapping</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-sm text-neutral-600 leading-relaxed">
            These are conceptual mappings, not a guarantee that every source
            field maps automatically. A Shopify product with size and colour
            options may need to become a WooCommerce variable product with
            corresponding attributes and individual variations — simply
            importing the title and images is not sufficient if customers must
            continue selecting those options.
          </p>
        </section>

        <section id="methods" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Three ways to migrate Shopify products to WooCommerce
          </h2>

          <h3 className="text-lg font-semibold mb-3">
            Method 1: Manual CSV export and import
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Export product information from Shopify as a CSV, review and modify
            the data, then use WooCommerce&rsquo;s product CSV importer where the
            data is compatible. Map columns, check variations, and handle images
            separately.
          </p>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            <strong>Advantages:</strong> No third-party tool required; full
            control over data. <strong>Limitations:</strong> Time-consuming for
            large catalogs; variations and images require careful handling.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Method 2: Dedicated migration plugins or services
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Automated extraction and transformation, often with support for
            larger catalogs and additional entities. Pricing, support, and
            migration scope vary by provider.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Method 3: Migration Master
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Migration Master prepares your Shopify product data for export. The
            workflow:
          </p>
          <ol className="list-decimal pl-6 space-y-2 mb-6 text-neutral-800 leading-relaxed">
            <li>
              Connect your Shopify store through the supported connection
              workflow.
            </li>
            <li>Fetch the supported content.</li>
            <li>
              Review the records and select which products to include.
            </li>
            <li>Confirm the export.</li>
            <li>
              Generate and download the destination-ready package.
            </li>
            <li>
              Import the generated files using the verified destination
              workflow.
            </li>
          </ol>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Migration Master is a data-preparation utility. You complete the
            final import into WordPress yourself. It does not replace every
            migration plugin or professional migration service.
          </p>
          <div className="mt-8 rounded-xl border border-[#a23b2e]/20 bg-[#a23b2e]/5 p-6 sm:p-8">
            <p className="text-lg font-bold text-gray-900 mb-2">
              Preparing a Shopify-to-WooCommerce migration?
            </p>
            <p className="text-sm text-gray-600 leading-relaxed max-w-xl mb-4">
              Explore Migration Master to review and prepare your store data for
              export.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full bg-[#a23b2e] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8a3226]"
            >
              Explore Migration Master
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M5 12h14M13 5l7 7-7 7" />
              </svg>
            </Link>
          </div>
        </section>

        <section id="walkthrough" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Migration Master walkthrough
          </h2>
          <p className="mb-6 text-neutral-600 leading-relaxed">
            The screenshots below walk through the Migration Master workflow
            using a sample product catalogue. The exact screens you see will
            differ based on your store, but the steps are the same.
          </p>
          {steps.map((step) => (
            <BlogStep key={step.number} {...step} />
          ))}
        </section>

        <section id="troubleshooting" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Common problems and troubleshooting
          </h2>

          <h3 className="text-lg font-semibold mb-3">
            Product images are missing
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Possible causes include inaccessible source image URLs, the
            destination importer being unable to retrieve remote files, hosting
            restrictions or timeout issues, and image attachment processing
            failures. Check that your Shopify images are publicly accessible
            and that your WordPress hosting allows large file uploads.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Product variations are incorrect
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Verify parent product and variation relationships, check for missing
            attributes, and confirm that option structures match WooCommerce
            variable product requirements.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Product categories do not match
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Shopify collections and WooCommerce categories are not identical
            structures. You may need to remap categories after import.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Product URLs have changed
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Shopify product handles and WooCommerce slugs may differ. Set up 301
            redirects from old URLs to new ones, and update internal links.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Some SEO information is missing
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Product descriptions and slugs do not automatically transfer all SEO
            plugin metadata. Check your SEO plugin settings after import.
          </p>

          <h3 className="text-lg font-semibold mt-8 mb-3">
            Duplicate products appear
          </h3>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            Check the destination catalogue for duplicates before retrying. Do
            not delete or re-import everything without first reviewing the
            current state.
          </p>
        </section>

        <section id="checklist" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Post-migration checklist
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-neutral-800">
            {[
              "Compare source and destination product counts",
              "Open several simple products — check titles and descriptions",
              "Test variable products and their options",
              "Check product images and gallery order",
              "Verify regular and sale prices",
              "Check SKUs and stock status",
              "Review product categories and tags",
              "Check product slugs and set up redirects if needed",
              "Review SEO titles and descriptions where supported",
              "Test the product pages on mobile",
              "Add products to the cart and test the purchasing journey",
            ].map((item) => (
              <li
                key={item}
                className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-3"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[#a23b2e]/40 bg-[#a23b2e]/10">
                  <svg
                    className="h-3 w-3 text-[#a23b2e]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                  >
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                </span>
                <span className="text-sm leading-snug">{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-neutral-800 leading-relaxed">
            A successful data import is not the same as a fully configured and
            tested WooCommerce store. Test a representative selection of simple
            and variable products before considering the migration complete.
          </p>
        </section>

        <section id="faq" className="scroll-mt-24">
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Frequently asked questions
          </h2>

          <div className="space-y-4">
            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Can I migrate Shopify products to WordPress without WooCommerce?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Product selling functionality normally requires an ecommerce
                solution such as WooCommerce. WordPress alone does not provide
                store features out of the box.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Can I transfer Shopify product variants to WooCommerce?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Shopify options map to WooCommerce attributes, and variants map
                to product variations. Migration Master supports variant data in
                its export — verify the results after import.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Will product images transfer?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Images are referenced in the export package. Verify that images
                download correctly and that alt text and filenames are preserved
                after import.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Will my Shopify product URLs remain the same?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Shopify and WooCommerce may use different URL structures. You
                may need 301 redirects from old product URLs to new WordPress
                paths.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Can I migrate thousands of Shopify products?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Feasibility depends on catalogue size, export processing,
                hosting resources, and destination import limits. Test with a
                smaller batch first.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Will my product descriptions and SEO metadata transfer?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Standard product content such as descriptions and slugs
                transfers. SEO plugin metadata and custom fields may not —
                verify support before migrating.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Does Migration Master automatically import products into
                WooCommerce?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                No. Migration Master prepares the export package. You complete
                the import using WordPress&rsquo;s native WXR importer on your
                destination website. See the{" "}
                <a
                  href="https://wordpress.org/documentation/article/importing-content-using-the-wordpress-importer/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 text-[#a23b2e] hover:text-[#8a3226]"
                >
                  official WordPress importer docs
                </a>{" "}
                for the import settings.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Does migrating products also migrate my Shopify theme?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                No. Product-data migration moves catalogue data only. Themes,
                checkout design, and apps are not part of the product export.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Can I migrate orders and customers too?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                Migration Master supports additional content types beyond
                products. Check the product documentation for the full list of
                supported entities.
              </p>
            </div>

            <div className="rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-[#a23b2e]/30 hover:bg-[#a23b2e]/[0.02]">
              <p className="font-medium text-gray-900 mb-1">
                Should I migrate directly to my live store?
              </p>
              <p className="text-sm text-gray-600 leading-relaxed">
                We recommend testing on a staging environment and keeping a
                backup before importing to your live store.
              </p>
            </div>
          </div>
        </section>

        <section>
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Related guides
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <li>
              <Link
                href="/blog/how-to-connect-shopify-to-migration-master"
                className="group flex flex-col gap-1 rounded-lg border border-gray-200 p-4 transition-colors hover:border-[#a23b2e]/40 hover:bg-[#a23b2e]/5"
              >
                <span className="font-medium text-gray-900 group-hover:text-[#a23b2e]">
                  How to connect Shopify to Migration Master
                </span>
                <span className="text-sm text-gray-500">
                  Step-by-step connection workflow
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/blog/will-you-lose-seo-rankings-shopify-to-wordpress"
                className="group flex flex-col gap-1 rounded-lg border border-gray-200 p-4 transition-colors hover:border-[#a23b2e]/40 hover:bg-[#a23b2e]/5"
              >
                <span className="font-medium text-gray-900 group-hover:text-[#a23b2e]">
                  Will you lose SEO rankings migrating Shopify to WordPress?
                </span>
                <span className="text-sm text-gray-500">
                  URL, redirect, and image preservation
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/blog/shopify-to-wordpress-price-comparison"
                className="group flex flex-col gap-1 rounded-lg border border-gray-200 p-4 transition-colors hover:border-[#a23b2e]/40 hover:bg-[#a23b2e]/5"
              >
                <span className="font-medium text-gray-900 group-hover:text-[#a23b2e]">
                  Shopify to WordPress migration tool pricing
                </span>
                <span className="text-sm text-gray-500">
                  Cost breakdown across providers
                </span>
              </Link>
            </li>
            <li>
              <Link
                href="/blog/how-to-migrate-shopify-store-content-to-wordpress"
                className="group flex flex-col gap-1 rounded-lg border border-gray-200 p-4 transition-colors hover:border-[#a23b2e]/40 hover:bg-[#a23b2e]/5"
              >
                <span className="font-medium text-gray-900 group-hover:text-[#a23b2e]">
                  How to migrate Shopify store content to WordPress
                </span>
                <span className="text-sm text-gray-500">
                  Pages, posts, categories, and images
                </span>
              </Link>
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-2xl font-semibold tracking-tight mb-6">
            Conclusion
          </h2>
          <p className="mb-4 text-neutral-800 leading-relaxed">
            A successful Shopify-to-WooCommerce product migration involves
            preparing the destination store, understanding product-data
            differences, choosing the appropriate export/import method, checking
            variations, images, prices, and inventory, and verifying the final
            product catalogue.
          </p>
          <p className="mb-6 text-neutral-800 leading-relaxed">
            Migration Master is an option for preparing supported store data for
            export — the final import is completed by you on your WordPress
            website.
          </p>
          <div className="mt-8 rounded-xl border border-[#a23b2e]/20 bg-[#a23b2e]/5 p-6 sm:p-8">
            <p className="text-lg font-bold text-gray-900 mb-2">
              Ready to prepare your product data for export?
            </p>
            <p className="text-sm text-gray-600 leading-relaxed max-w-xl mb-4">
              Connect your Shopify store and review your export manifest before
              committing to a full migration.
            </p>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 rounded-full bg-[#a23b2e] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#8a3226]"
            >
              Connect your store
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M5 12h14M13 5l7 7-7 7" />
              </svg>
            </Link>
          </div>
        </section>
      </div>
    </BlogArticle>
  );
}
