import type { Metadata } from "next";

import { fitDescription } from "@/lib/seo/fit";

import { ADS_SITE_PAGES, ADS_SITE_URL, MAIN_SITE_URL, adsUrl } from "./site";

/**
 * Search and share metadata for one ad-site page: its own title and description, an ABSOLUTE canonical on
 * ad.frenzsave.com (the page is also reachable at its internal /ads-site path, which must never be the one indexed),
 * Open Graph and a Twitter card. The title is the page's own; the layout's template adds " · Frenzsave Ads".
 */
const SHARE_IMAGE = `${MAIN_SITE_URL}/opengraph-image`;

export function adsPageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean }): Metadata {
  const url = adsUrl(input.path);
  const description = fitDescription(input.description);
  const shareTitle = input.absoluteTitle ? input.title : `${input.title} · Frenzsave Ads`;
  return {
    title: input.absoluteTitle ? { absolute: input.title } : input.title,
    description,
    alternates: { canonical: url },
    // the one share card every Frenzsave page uses (owner, 2026-10-25: the F mark alone, no text) — served by frenzsave.com
    openGraph: { type: "website", url, siteName: "Frenzsave Ads", title: shareTitle, description, locale: "en_US", images: [{ url: SHARE_IMAGE, width: 1200, height: 630, alt: "Frenzsave" }] },
    twitter: { card: "summary_large_image", title: shareTitle, description, images: [SHARE_IMAGE] },
    robots: { index: true, follow: true },
  };
}

/** The organisation behind the ad site — the same company as frenzsave.com. */
export const ADS_ORGANIZATION_LD = {
  "@type": "Organization",
  "@id": `${MAIN_SITE_URL}/#organization`,
  name: "Frenzsave",
  url: MAIN_SITE_URL,
  logo: `${MAIN_SITE_URL}/brand/frenz-logo.png`,
  department: {
    "@type": "Organization",
    "@id": `${ADS_SITE_URL}/#ads`,
    name: "Frenzsave Ads",
    url: ADS_SITE_URL,
    description: "The advertising platform of Frenzsave: self-serve and managed campaigns for businesses, agencies and brands.",
  },
};

export const ADS_WEBSITE_LD = {
  "@type": "WebSite",
  "@id": `${ADS_SITE_URL}/#website`,
  name: "Frenzsave Ads",
  url: ADS_SITE_URL,
  inLanguage: "en",
  publisher: { "@id": `${MAIN_SITE_URL}/#organization` },
};

/** BreadcrumbList for a page: Frenzsave Ads › <page>. */
export function breadcrumbLd(path: string, name?: string) {
  const items = [{ name: "Frenzsave Ads", url: ADS_SITE_URL }];
  if (path !== "/") items.push({ name: name ?? ADS_SITE_PAGES.find((p) => p.path === path)?.label ?? path, url: adsUrl(path) });
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })),
  };
}

/** One page's whole graph: the organisation, the site, the page and its breadcrumbs, plus any page-specific nodes. */
export function pageGraph(input: { path: string; title: string; description: string; extra?: unknown[] }) {
  const url = adsUrl(input.path);
  return {
    "@context": "https://schema.org",
    "@graph": [
      ADS_ORGANIZATION_LD,
      ADS_WEBSITE_LD,
      { "@type": "WebPage", "@id": `${url}#page`, url, name: input.title, description: input.description, isPartOf: { "@id": `${ADS_SITE_URL}/#website` }, breadcrumb: breadcrumbLd(input.path) },
      ...(input.extra ?? []),
    ],
  };
}
