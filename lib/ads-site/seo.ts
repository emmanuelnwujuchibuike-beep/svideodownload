import type { Metadata } from "next";

import { makeSiteSeo } from "@/lib/subsites/seo";

import { ADS_SITE_PAGES, ADS_SITE_URL } from "./site";
import { getAdTopic } from "./topics";

/**
 * ad.frenzsave.com's search and share metadata — the shared subdomain helpers (lib/subsites/seo.ts) bound to the ad
 * site. The page's title is its own; the layout's template adds " · Frenzsave Ads".
 */
const seo = makeSiteSeo({
  url: ADS_SITE_URL,
  name: "Frenzsave Ads",
  id: "ads",
  description: "The advertising platform of Frenzsave: self-serve and managed campaigns for businesses, agencies and brands.",
});

export function adsPageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean }): Metadata {
  return seo.pageMetadata(input);
}

export const ADS_ORGANIZATION_LD = seo.organizationLd;
export const ADS_WEBSITE_LD = seo.websiteLd;

const crumbOf = (path: string) => ADS_SITE_PAGES.find((p) => p.path === path)?.label ?? getAdTopic(path.slice(1))?.h1 ?? path;

/** BreadcrumbList for a page: Frenzsave Ads › <page>. */
export function breadcrumbLd(path: string, name?: string) {
  return seo.breadcrumbLd(path, name ?? crumbOf(path));
}

/** One page's whole graph: the organisation, the site, the page and its breadcrumbs, plus any page-specific nodes. */
export function pageGraph(input: { path: string; title: string; description: string; extra?: unknown[] }) {
  return seo.pageGraph({ ...input, crumb: crumbOf(input.path) });
}
