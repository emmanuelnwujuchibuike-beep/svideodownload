import type { Metadata } from "next";
import Link from "next/link";

import { DownloadSiteFooter as SiteFooter, DownloadSiteHeader as SiteHeader } from "@/features/download-site/chrome";
import { DownloadHero } from "@/features/download-site/studio";
import { DOWNLOAD_GUIDES, type DownloadGuide } from "@/lib/seo/download-guides";
import { fitDescription, fitTitle } from "@/lib/seo/fit";
import { jsonLd } from "@/lib/seo/json-ld";
import { withSocial } from "@/lib/seo/page-metadata";
import { DOWNLOAD_SITE_URL as SITE_URL } from "@/lib/download-site/site";
import { DownloadKeywordHubSections } from "@/features/download-site/keyword-page";
import { DOWNLOAD_KEYWORD_PAGES } from "@/lib/download-site/keywords";

export const dynamic = "force-static";

export const metadata: Metadata = withSocial({
  title: fitTitle("Guides — save videos, stories and clips"),
  description: fitDescription(
    "Step-by-step guides to saving Snapchat Stories, TikToks without watermark, Instagram Stories and Reels, X, Facebook, Pinterest and Telegram videos — and clipping.",
  ),
  alternates: { canonical: "/guides" },
});

/**
 * The Guides hub (owner's SEO brief, 2026-11-28 §6: a "Guides" link in the main navigation). Lists every download
 * guide (lib/seo/download-guides), grouped the way people search: by platform, then the clipping how-tos. Static —
 * the whole list is in the first HTML response.
 */
const GROUPS: { title: string; match: (g: DownloadGuide) => boolean }[] = [
  { title: "Snapchat", match: (g) => g.platform === "snapchat" },
  { title: "TikTok", match: (g) => g.platform === "tiktok" },
  { title: "Instagram", match: (g) => g.platform === "instagram" },
  { title: "X, Facebook, Pinterest & Telegram", match: (g) => !!g.platform && ["twitter", "facebook", "pinterest", "telegram"].includes(g.platform) },
  { title: "Clipping & recording", match: (g) => !g.platform },
];

export default function GuidesPage() {
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: "Frenzsave guides",
      url: `${SITE_URL}/guides`,
      hasPart: [...DOWNLOAD_GUIDES, ...DOWNLOAD_KEYWORD_PAGES].map((g) => ({ "@type": "WebPage", name: g.h1, url: `${SITE_URL}/${g.slug}` })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${SITE_URL}/guides` },
      ],
    },
  ];
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <SiteHeader overHero />
      <main className="dls-page">
        <DownloadHero
          page="/guides"
          crumbs={
            <nav aria-label="Breadcrumb">
              <ol className="flex flex-wrap items-center gap-2">
                <li>
                  <Link href="/" className="transition hover:text-foreground">
                    Home
                  </Link>
                </li>
                <li aria-hidden>/</li>
                <li aria-current="page" className="text-foreground">
                  Guides
                </li>
              </ol>
            </nav>
          }
          eyebrow="Guides"
          title="Guides for saving videos, Stories and clips"
          lead="Step-by-step help for keeping the videos and photos you find — in their original quality, without screen recording — and for clipping them into short posts."
        />
        <div className="container max-w-4xl pb-20">
        {GROUPS.map((grp) => {
          const items = DOWNLOAD_GUIDES.filter(grp.match);
          if (!items.length) return null;
          return (
            <section key={grp.title} className="mt-12">
              <h2 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{grp.title}</h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {items.map((g) => (
                  <li key={g.slug}>
                    <Link href={`/${g.slug}`} className="block rounded-[22px] border border-border/70 bg-card p-5 shadow-card transition hover:-translate-y-0.5">
                      <span className="text-base font-semibold">{g.h1}</span>
                      <span className="mt-1 block text-sm text-muted-foreground">{g.sub}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <DownloadKeywordHubSections />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
