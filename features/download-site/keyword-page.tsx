import { Check, CircleHelp, Download } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { RightsNotice } from "@/components/legal/rights-notice";
import { DownloadSiteFooter as SiteFooter, DownloadSiteHeader as SiteHeader } from "@/features/download-site/chrome";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { DownloadBox } from "@/features/downloads/download-box";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { Card } from "@/features/frenz-ui/primitives";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { DOWNLOAD_KEYWORD_GROUPS, DOWNLOAD_KEYWORD_PAGES } from "@/lib/download-site/keywords";
import { DOWNLOAD_SITE_URL as siteUrl } from "@/lib/download-site/site";
import type { MultiLinkPublicConfig } from "@/lib/downloads/multi-link-config";
import { CRITICAL_CSS as DOWNLOADER_CSS } from "@/lib/perf/critical/downloader";
import { fitDescription, fitTitle } from "@/lib/seo/fit";
import { jsonLd } from "@/lib/seo/json-ld";
import { relatedKeywordPages, type KeywordPage } from "@/lib/subsites/keyword-pages";

/**
 * A download.frenzsave.com keyword page (lib/download-site/keywords.ts): the same plain-white hero and REAL paste box as
 * the platform pages (app/(download)/download-site/[downloader]/page.tsx), then the page's own reasons, the steps, tips,
 * questions and onward links. Nothing here states a number; the guest gate's wording matches the platform pages.
 */

export const findDownloadKeyword = (slug: string) => DOWNLOAD_KEYWORD_PAGES.find((p) => p.slug === slug);

export function downloadKeywordMetadata(p: KeywordPage): Metadata {
  const description = fitDescription(p.description);
  return {
    title: fitTitle(p.title),
    description,
    alternates: { canonical: `/${p.slug}` },
    openGraph: { type: "website", url: `${siteUrl}/${p.slug}`, siteName: "FrenzSave", title: p.title, description },
    twitter: { card: "summary_large_image", title: p.title, description },
    robots: { index: true, follow: true },
  };
}

const STEPS = [
  { title: "Copy the link", body: "Open the post in its app or website and tap Share, then Copy link." },
  { title: "Paste it above", body: "Paste the link in the box. The video, photo or audio options appear with a preview." },
  { title: "Save the file", body: "Choose the format and quality, then save it to your phone or computer." },
] as const;

const CARD = "rounded-[22px] border border-frenz-line p-6";
const PILL = "inline-block rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-medium transition hover:bg-frenz-fill";

export function DownloadKeywordPage({
  page: p,
  multiLink,
  serviceNotice,
}: {
  page: KeywordPage;
  multiLink: MultiLinkPublicConfig;
  serviceNotice: boolean;
}) {
  const group = DOWNLOAD_KEYWORD_GROUPS.find((g) => g.id === p.group);
  const related = relatedKeywordPages(DOWNLOAD_KEYWORD_PAGES, p);
  const url = `${siteUrl}/${p.slug}`;
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: p.faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: p.h1,
      step: STEPS.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.body })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
        { "@type": "ListItem", position: 2, name: "Guides", item: `${siteUrl}/guides` },
        { "@type": "ListItem", position: 3, name: p.h1, item: url },
      ],
    },
  ];

  return (
    <>
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <SiteHeader />
      <main>
        <nav aria-label="Breadcrumb" className="container max-w-5xl pt-6 sm:pt-8">
          <ol className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <li>
              <Link href="/" className="transition hover:text-foreground">
                Home
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li>
              <Link href="/guides" className="transition hover:text-foreground">
                Guides
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="text-foreground">
              {p.h1}
            </li>
          </ol>
        </nav>

        {/* the plain white hero of every download page (owner, 2026-12-05) */}
        <section className="pb-12 pt-8 sm:pt-14">
          <div className="container max-w-5xl">
            <div className="flex flex-col items-center text-center">
              <span className="inline-flex items-center gap-2 rounded-full border border-frenz-line px-3.5 py-1.5 text-[13px] font-medium text-foreground/80">
                <Download className="h-3.5 w-3.5" aria-hidden />
                {group?.title ?? "Guide"}
              </span>
              <h1 className="mt-6 max-w-3xl text-balance font-brand text-[2.4rem] font-bold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-[3.6rem]">
                {p.h1}
              </h1>
              <p className="mt-5 max-w-xl text-pretty text-[17px] leading-relaxed text-foreground/70 sm:text-[18px]">{p.lead}</p>

              <div className="frenz-ui -mx-4 mt-10 w-[calc(100%+2rem)] scroll-mt-24 text-left text-frenz-ink sm:mx-0 sm:w-full sm:max-w-3xl" id="download">
                {serviceNotice ? <ServiceNotice className="mb-3" /> : null}
                <Card as="section" raised aria-label="Download a link" className="rounded-[22px] p-2 sm:rounded-[26px] sm:p-3.5">
                  <DownloadBox surface="frenz" multiLink={multiLink} />
                </Card>
                <MultiLinkButton config={multiLink} surface="frenz" className="mt-3" />
              </div>

              <p className="mt-5 text-sm text-muted-foreground">Free · your first download needs no account · iPhone, Android &amp; PC</p>
              <RightsNotice className="mt-2 max-w-xl text-muted-foreground" />
            </div>
            <DownloadDisclaimer variant="card" className="mt-6" />
          </div>
        </section>

        <section className="border-t border-border/60 py-14 sm:py-16">
          <div className="container max-w-5xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">Why use Frenzsave for this</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {p.why.map((w) => (
                <p key={w.slice(0, 40)} className={`${CARD} text-[15px] leading-relaxed`}>
                  {w}
                </p>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-border/60 py-14 sm:py-16">
          <div className="container max-w-5xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">How it works</h2>
            <ol className="mt-6 grid gap-4 sm:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className={CARD}>
                  <span className="font-brand text-[1.4rem] font-bold tabular-nums text-foreground">{i + 1}</span>
                  <h3 className="mt-2 text-[16px] font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-t border-border/60 py-14 sm:py-16">
          <div className="container max-w-5xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">Tips</h2>
            <ul className="mt-6 grid gap-3">
              {p.tips.map((t) => (
                <li key={t} className="flex gap-3 text-[15px] leading-relaxed">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-foreground" aria-hidden />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="border-t border-border/60 py-14 sm:py-16">
          <div className="container max-w-3xl">
            <h2 className="flex items-center gap-2 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              <CircleHelp className="h-6 w-6" aria-hidden /> Questions
            </h2>
            <div className="mt-6 divide-y divide-frenz-line rounded-[22px] border border-frenz-line">
              {p.faq.map((f) => (
                <details key={f.q} className="px-6 py-4">
                  <summary className="cursor-pointer list-none text-[15.5px] font-semibold">{f.q}</summary>
                  <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-border/60 py-14 sm:py-16">
          <div className="container max-w-5xl">
            <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">Related</h2>
            <ul className="mt-6 flex flex-wrap gap-2">
              {related.map((r) => (
                <li key={r.slug}>
                  <Link href={`/${r.slug}`} className={PILL}>
                    {r.h1}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/guides" className={`${PILL} font-semibold`}>
                  All guides
                </Link>
              </li>
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

/** The keyword pages on the /guides hub, grouped (the platform guides stay above them). */
export function DownloadKeywordHubSections() {
  return (
    <>
      {DOWNLOAD_KEYWORD_GROUPS.map((g) => (
        <section key={g.id} className="mt-12">
          <h2 className="text-xl font-semibold tracking-[-0.02em] sm:text-2xl">{g.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{g.lead}</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {DOWNLOAD_KEYWORD_PAGES.filter((p) => p.group === g.id).map((p) => (
              <li key={p.slug}>
                <Link href={`/${p.slug}`} className="block rounded-[22px] border border-border/70 bg-card p-5 shadow-card transition hover:-translate-y-0.5">
                  <span className="text-base font-semibold">{p.h1}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{p.lead}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
