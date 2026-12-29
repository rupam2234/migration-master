import { Main } from "../index";
import { SITE_URL } from "@/lib/site";
import { FAQS } from "@/lib/faq";

const HOMEPAGE_DESCRIPTION =
  "Migration Master is a Shopify and WooCommerce migration utility that moves your products, orders, customers, collections, pages, blog posts, and images in either direction, while keeping your links working and your SEO intact.";

const HOMEPAGE_TITLE =
  "Shopify ↔ WooCommerce Migration Tool | Migration Master";

const softwareApplicationLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Migration Master",
  url: SITE_URL,
  description: HOMEPAGE_DESCRIPTION,
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
};

const faqPageLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((item) => ({
    "@type": "Question",
    name: item.q,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.a,
    },
  })),
};

export const metadata = {
  title: HOMEPAGE_TITLE,
  description: HOMEPAGE_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
    url: "/",
    siteName: "Migration Master",
    type: "website",
    images: ["/images/migration-master-opengraph-image.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: HOMEPAGE_TITLE,
    description: HOMEPAGE_DESCRIPTION,
  },
};

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(softwareApplicationLd),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqPageLd) }}
      />
      <Main />
    </>
  );
}
