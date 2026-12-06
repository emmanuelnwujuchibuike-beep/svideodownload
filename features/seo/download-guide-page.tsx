import { Check, ChevronDown, CircleHelp, MonitorSmartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { NEU_RAISED } from "@/components/landing/landing-classes";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { RightsNotice } from "@/components/legal/rights-notice";
import { DownloadSiteFooter as SiteFooter, DownloadSiteHeader as SiteHeader } from "@/features/download-site/chrome";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { DownloadBox } from "@/features/downloads/download-box";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { Card } from "@/features/frenz-ui/primitives";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import type { MultiLinkPublicConfig } from "@/lib/downloads/multi-link-config";
import { CRITICAL_CSS as DOWNLOADER_CSS } from "@/lib/perf/critical/downloader";
import { BRAND_ICONS } from "@/lib/platform-icons";
import { getDownloadGuide, type DownloadGuide } from "@/lib/seo/download-guides";
import { downloadGuideJsonLd } from "@/lib/seo/download-guides/json-ld";
import { fitDescription, fitTitle } from "@/lib/seo/fit";
import { jsonLd } from "@/lib/seo/json-ld";

/**
 * THE SEO DOWNLOAD GUIDE TEMPLATE (owner's SEO brief, 2026-11-28, §3). One layout for every guide in
 * lib/seo/download-guides, top to bottom: breadcrumb → hero (H1, one-line sub, the REAL paste box) → intro → "Why not
 * just screen record or screenshot?" → three illustrated steps → the guide's own sections → features → FAQ (+ FAQPage
 * JSON-LD) → related guides. Server-rendered and static: every word is in the first HTML response.
 *
 * It wears the platform pages' look (app/(marketing)/[downloader]/page.tsx) — a plain white hero (2026-12-05) around the
 * same white card and DownloadBox the landing uses — so a guide and a platform page feel like one site.
 */
export function downloadGuideMetadata(g: DownloadGuide): Metadata {
  const url = `/${g.slug}`;
  return {
    title: fitTitle(g.title),
    description: fitDescription(g.description),
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: { type: "article", url, siteName: "Frenzsave", title: g.title, description: fitDescription(g.description) },
    twitter: { card: "summary_large_image", title: g.title, description: fitDescription(g.description) },
  };
}

export function DownloadGuidePage({ guide: g, multiLink, serviceNotice }: { guide: DownloadGuide; multiLink: MultiLinkPublicConfig; serviceNotice: boolean }) {
  const Icon = g.platform ? BRAND_ICONS[g.platform] : MonitorSmartphone;
  const related = g.related.map((slug) => getDownloadGuide(slug)).filter((r): r is DownloadGuide => !!r);

  return (
    <>
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(downloadGuideJsonLd(g)) }} />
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
              {g.name}
            </li>
          </ol>
        </nav>

        {/* Hero: the H1, the one-line sub and the real paste box — use the tool without leaving the guide */}
        <section className="pb-10 pt-8 sm:pt-12">
          <div className="container max-w-5xl">
            {/* plain white (owner, 2026-12-05: "remove all color hero … professional premium, simple and classic") */}
            <div>
              <div className="flex flex-col items-center text-center">
                <span className="inline-flex items-center gap-2 rounded-full border border-frenz-line px-3.5 py-1.5 text-[13px] font-medium text-foreground/80">
                  {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
                  {g.kind === "tool" ? "Frenzsave guide" : "How-to guide"}
                </span>
                <h1 className="mt-6 max-w-3xl text-balance font-brand text-[2.3rem] font-bold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-[3.3rem]">{g.h1}</h1>
                <p className="mt-5 max-w-xl text-pretty text-[17px] leading-relaxed text-foreground/70 sm:text-[18px]">{g.sub}</p>

                <div className="frenz-ui -mx-4 mt-10 w-[calc(100%+2rem)] scroll-mt-24 text-left text-frenz-ink sm:mx-0 sm:w-full sm:max-w-3xl" id="download">
                  {serviceNotice ? <ServiceNotice className="mb-3" /> : null}
                  <Card as="section" raised aria-label="Download a link" className="rounded-[22px] p-2 sm:rounded-[26px] sm:p-3.5">
                    <DownloadBox surface="frenz" multiLink={multiLink} />
                  </Card>
                  <MultiLinkButton config={multiLink} surface="frenz" className="mt-3" />
                </div>
                <p className="mt-5 text-sm text-muted-foreground">
                  {g.kind === "tool"
                    ? "Free · your first download needs no account · iPhone, Android & PC"
                    : "Works with TikTok, Instagram, Snapchat, X, Facebook, Pinterest and Telegram links"}
                </p>
                <RightsNotice className="mt-2 max-w-xl text-muted-foreground" />
              </div>
            </div>
            <DownloadDisclaimer variant="card" className="mt-6" />
          </div>
        </section>

        <article className="container max-w-3xl pb-16">
          <div className="space-y-4 text-[17px] leading-relaxed text-foreground/90">
            {g.intro.map((p) => (
              <p key={p.slice(0, 40)}>{p}</p>
            ))}
          </div>

          <section className="mt-14" aria-labelledby="why-not">
            <h2 id="why-not" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Why not just screen record or screenshot?
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-muted-foreground">{g.whyNot.lead}</p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {g.whyNot.points.map((pt) => (
                <li key={pt.title} className={`rounded-[22px] p-5 ${NEU_RAISED}`}>
                  <h3 className="text-base font-semibold">{pt.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{pt.body}</p>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-14" aria-labelledby="how-to">
            <h2 id="how-to" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              {g.kind === "tool" ? "How to do it in three steps" : "Step by step"}
            </h2>
            <ol className="mt-6 space-y-6">
              {g.steps.map((s, i) => (
                <li key={s.title} className={`overflow-hidden rounded-[22px] ${NEU_RAISED}`}>
                  {/* illustrated step: real dimensions (no layout shift), lazy, described by its alt text */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/guides/step-${i + 1}.svg`} alt={s.imageAlt} width={640} height={400} loading="lazy" decoding="async" className="aspect-[8/5] w-full bg-secondary/40 object-cover" />
                  <div className="p-5 sm:p-6">
                    <h3 className="text-lg font-semibold">
                      <span className="mr-2 text-primary">{i + 1}.</span>
                      {s.title}
                    </h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {g.sections.map((sec) => (
            <section key={sec.h2} className="mt-14">
              <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">{sec.h2}</h2>
              <div className="mt-4 space-y-4 text-[16px] leading-relaxed text-foreground/90">
                {sec.paragraphs.map((p) => (
                  <p key={p.slice(0, 40)}>{p}</p>
                ))}
              </div>
            </section>
          ))}

          <section className="mt-14" aria-labelledby="features">
            <h2 id="features" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              What you get with Frenzsave
            </h2>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {g.features.map((f) => (
                <li key={f.id} className={`flex gap-3 rounded-[22px] p-5 ${NEU_RAISED}`}>
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <div>
                    <h3 className="text-base font-semibold">{f.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">{f.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-14" aria-labelledby="faq">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs font-medium text-muted-foreground">
              <CircleHelp className="h-3 w-3" /> FAQ
            </span>
            <h2 id="faq" className="mt-4 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Frequently asked questions
            </h2>
            <div className="mt-6 space-y-3">
              {g.faqs.map((f) => (
                <details key={f.q} className={`group rounded-[22px] p-5 open:shadow-card sm:p-6 ${NEU_RAISED}`}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          {related.length ? (
            <section className="mt-14" aria-labelledby="related">
              <h2 id="related" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                Related guides
              </h2>
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {related.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/${r.slug}`} className={`block rounded-[22px] p-5 transition hover:-translate-y-0.5 ${NEU_RAISED}`}>
                      <span className="text-base font-semibold text-foreground">{r.h1}</span>
                      <span className="mt-1 block text-sm text-muted-foreground">{r.sub}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-sm">
                <Link href="/guides" className="font-semibold text-primary hover:underline">
                  See every Frenzsave guide
                </Link>
              </p>
            </section>
          ) : null}
        </article>
      </main>
      <SiteFooter />
    </>
  );
}
