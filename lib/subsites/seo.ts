import type { Metadata } from "next";

import { fitDescription } from "@/lib/seo/fit";

/**
 * Search and share metadata for a product subdomain's pages, shared by every subsite: each page's own title and
 * description, an ABSOLUTE canonical on the subdomain (its internal folder path must never be the one indexed), Open
 * Graph and a Twitter card, and the page's structured-data graph (the Frenzsave organisation, the site, the page and
 * its breadcrumbs). `makeSiteSeo(config)` binds it to one site.
 */

const MAIN = "https://www.frenzsave.com";
/** The one share card every Frenzsave page uses (owner, 2026-10-25: the F mark alone, no text) — served by frenzsave.com. */
const SHARE_IMAGE = `${MAIN}/opengraph-image`;

export interface SiteSeoConfig {
  /** https://ad.frenzsave.com */
  url: string;
  /** "Frenzsave Ads" */
  name: string;
  /** a fragment id for the site's node in the graph ("ads", "ai") */
  id: string;
  description: string;
}

export function makeSiteSeo(c: SiteSeoConfig) {
  const urlOf = (path: string) => `${c.url}${path === "/" ? "" : path}`;

  function pageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean; type?: "website" | "article"; modifiedTime?: string }): Metadata {
    const url = urlOf(input.path);
    const description = fitDescription(input.description);
    const shareTitle = input.absoluteTitle ? input.title : `${input.title} · ${c.name}`;
    return {
      title: input.absoluteTitle ? { absolute: input.title } : input.title,
      description,
      alternates: { canonical: url },
      openGraph: {
        type: input.type ?? "website",
        url,
        siteName: c.name,
        title: shareTitle,
        description,
        locale: "en_US",
        images: [{ url: SHARE_IMAGE, width: 1200, height: 630, alt: "Frenzsave" }],
        ...(input.modifiedTime ? { modifiedTime: input.modifiedTime } : {}),
      },
      twitter: { card: "summary_large_image", title: shareTitle, description, images: [SHARE_IMAGE] },
      robots: { index: true, follow: true },
    };
  }

  const organizationLd = {
    "@type": "Organization",
    "@id": `${MAIN}/#organization`,
    name: "Frenzsave",
    url: MAIN,
    logo: `${MAIN}/brand/frenz-logo.png`,
    department: { "@type": "Organization", "@id": `${c.url}/#${c.id}`, name: c.name, url: c.url, description: c.description },
  };

  const websiteLd = {
    "@type": "WebSite",
    "@id": `${c.url}/#website`,
    name: c.name,
    url: c.url,
    inLanguage: "en",
    publisher: { "@id": `${MAIN}/#organization` },
  };

  /** BreadcrumbList for a page: <site> › <page>. */
  function breadcrumbLd(path: string, name: string) {
    const items = [{ name: c.name, url: c.url }];
    if (path !== "/") items.push({ name, url: urlOf(path) });
    return { "@type": "BreadcrumbList", itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: it.url })) };
  }

  /** One page's whole graph: the organisation, the site, the page and its breadcrumbs, plus page-specific nodes. */
  function pageGraph(input: { path: string; title: string; description: string; crumb: string; extra?: unknown[] }) {
    const url = urlOf(input.path);
    return {
      "@context": "https://schema.org",
      "@graph": [
        organizationLd,
        websiteLd,
        { "@type": "WebPage", "@id": `${url}#page`, url, name: input.title, description: input.description, isPartOf: { "@id": `${c.url}/#website` }, breadcrumb: breadcrumbLd(input.path, input.crumb) },
        ...(input.extra ?? []),
      ],
    };
  }

  return { pageMetadata, pageGraph, breadcrumbLd, organizationLd, websiteLd, urlOf };
}
