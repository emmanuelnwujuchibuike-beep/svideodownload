// the guides live on download.frenzsave.com since 2026-12-05 (lib/download-site/site.ts)
import { DOWNLOAD_SITE_URL as SITE_URL } from "@/lib/download-site/site";

import type { DownloadGuide } from "./types";

/**
 * A download guide's structured data — what the page shows, nothing more: its breadcrumb (Home › Guides › the guide),
 * its FAQ, its three steps as a HowTo, and on tool pages the tool itself. No aggregateRating: there is no review system
 * to back one (see the platform pages' note). Pure, so it is rendered by features/seo/download-guide-page.tsx and
 * checked by download-guides.test.ts.
 */
export function downloadGuideJsonLd(g: DownloadGuide): object[] {
  const url = `${SITE_URL}/${g.slug}`;
  const ld: object[] = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE_URL}/guides` },
        { "@type": "ListItem", position: 3, name: g.name, item: url },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: g.faqs.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: g.h1,
      step: g.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.body, image: `${SITE_URL}/guides/step-${i + 1}.svg` })),
    },
  ];
  if (g.kind === "tool") {
    ld.push({
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Frenzsave",
      applicationCategory: "MultimediaApplication",
      operatingSystem: "iOS, Android, Windows, macOS, Linux",
      url,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: g.description,
    });
  }
  return ld;
}
