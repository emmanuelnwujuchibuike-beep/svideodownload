import {
  ChevronDown,
  Laptop,
  Monitor,
  ShieldCheck,
  Smartphone,
  Zap,
  CircleHelp,
} from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import Link from "next/link";

import { NEU_RAISED } from "@/components/landing/landing-classes";
import { jsonLd } from "@/lib/seo/json-ld";
import { DownloadSiteFooter as SiteFooter, DownloadSiteHeader as SiteHeader } from "@/features/download-site/chrome";
import { RightsNotice } from "@/components/legal/rights-notice";
import { RecommendedTools } from "@/components/monetization/recommended-tools";
import { DownloaderLinks } from "@/components/seo/downloader-links";
import { RelatedLinks } from "@/components/seo/related-links";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { DownloadBox } from "@/features/downloads/download-box";
import { Card } from "@/features/frenz-ui/primitives";
import { getMultiLinkSettings, publicMultiLinkConfig } from "@/lib/downloads/multi-link";
import { BRAND_ICONS } from "@/lib/platform-icons";
import { platformContentFor } from "@/lib/seo/platform-content";
import { getSeoPage, howToSteps, SEO_SLUGS } from "@/lib/seo/seo-pages";
import { DOWNLOAD_SITE_URL as siteUrl } from "@/lib/download-site/site";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { CRITICAL_CSS as DOWNLOADER_CSS } from "@/lib/perf/critical/downloader";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { getLandingSettings } from "@/lib/landing/settings";
import { fitDescription, fitTitle } from "@/lib/seo/fit";
import { DownloadGuidePage, downloadGuideMetadata } from "@/features/seo/download-guide-page";
import { DOWNLOAD_GUIDE_SLUGS, getDownloadGuide } from "@/lib/seo/download-guides";
import { DownloadKeywordPage, downloadKeywordMetadata, findDownloadKeyword } from "@/features/download-site/keyword-page";
import { DOWNLOAD_KEYWORD_SLUGS } from "@/lib/download-site/keyword-slugs";

/*
 * Static by contract, not by inference. Vercel was building `/` as DYNAMIC while
 * this repo built it static, which silently made it uncacheable at the edge and
 * cost ~800-4700ms of TTFB before anyone noticed. This page reads no cookies, no
 * headers and no searchParams, so it declares that rather than hoping the builder
 * infers it. ISR still applies via `revalidate` in app/layout.tsx.
 */
export const dynamic = "force-static";

/*
  download.frenzsave.com/<slug> (lib/download-site/site.ts): the platform downloader pages and the download guides,
  moved from frenzsave.com on 2026-12-05 (owner chose "Move them"). The category hubs that shared the old slot stay on
  frenzsave.com (app/(marketing)/[downloader]/page.tsx). Four guides reuse a platform page's URL, so the list is
  de-duplicated and a guide always wins over the old platform page below.
*/
export function generateStaticParams() {
  const slugs = new Set([...DOWNLOAD_GUIDE_SLUGS, ...SEO_SLUGS, ...DOWNLOAD_KEYWORD_SLUGS]);
  return [...slugs].map((downloader) => ({ downloader }));
}

export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ downloader: string }>;
}): Promise<Metadata> {
  const { downloader } = await params;
  const guide = getDownloadGuide(downloader);
  if (guide) return downloadGuideMetadata(guide);
  const keyword = findDownloadKeyword(downloader);
  if (keyword) return downloadKeywordMetadata(keyword);
  const page = getSeoPage(downloader);
  if (!page) return {};

  const url = `${siteUrl}/${page.slug}`;
  return {
    title: fitTitle(page.title),
    description: fitDescription(page.description),
    alternates: { canonical: `/${page.slug}` },
    openGraph: {
      type: "website",
      url,
      siteName: "FrenzSave",
      title: page.title,
      description: fitDescription(page.description),
    },
    twitter: {
      card: "summary_large_image",
      title: page.title,
      description: fitDescription(page.description),
    },
    robots: { index: true, follow: true },
  };
}

export default async function DownloaderPage({
  params,
}: {
  params: Promise<{ downloader: string }>;
}) {
  const { downloader } = await params;
  const guide = getDownloadGuide(downloader);
  if (guide) {
    const [guideMultiLink, guideLanding] = await Promise.all([getMultiLinkSettings(), getLandingSettings()]);
    return <DownloadGuidePage guide={guide} multiLink={publicMultiLinkConfig(guideMultiLink)} serviceNotice={guideLanding.serviceNoticeEnabled} />;
  }
  // the keyword pages (lib/download-site/keywords.ts) — the same white hero and paste box
  const keyword = findDownloadKeyword(downloader);
  if (keyword) {
    const [kwMultiLink, kwLanding] = await Promise.all([getMultiLinkSettings(), getLandingSettings()]);
    return <DownloadKeywordPage page={keyword} multiLink={publicMultiLinkConfig(kwMultiLink)} serviceNotice={kwLanding.serviceNoticeEnabled} />;
  }
  const page = getSeoPage(downloader);
  if (!page) notFound();

  // Admin visibility for the Multi-Link batch downloader. A settings read on a
  // force-static page is fine here: it is cached in-process (so the ~148 pages
  // share one query at build) and ISR regenerates within the root layout's
  // 60s revalidate, exactly like getPlatformStatus on the landing hero.
  const [multiLink, landing] = await Promise.all([getMultiLinkSettings(), getLandingSettings()]);

  const Icon = BRAND_ICONS[page.platformId];
  const steps = howToSteps(page.brand, page.thing);
  const url = `${siteUrl}/${page.slug}`;

  const softwareLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: page.title,
    applicationCategory: "MultimediaApplication",
    operatingSystem: "iOS, Android, Windows, macOS, Linux",
    url,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    /*
      🔴 No `aggregateRating` (removed 2026-08-16 SEO audit). This was a
      hardcoded `4.9 / 18420` literal, identical across all ~148 pages, with
      no review system anywhere in the codebase backing it — a fabricated
      rating is a real Google structured-data policy violation (fake review
      markup), not just a style nit, and directly contradicts this project's
      own standard against invented numbers (see lib/seo/wallpapers.ts's "no
      invented star rating" note). Add it back only if/when a real per-page
      rating source exists.
    */
    description: page.description,
  };
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: page.faqs.map((ff) => ({
      "@type": "Question",
      name: ff.q,
      acceptedAnswer: { "@type": "Answer", text: ff.a },
    })),
  };
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      { "@type": "ListItem", position: 2, name: page.brand, item: url },
    ],
  };
  /*
    The platform's OWN written walkthrough, where one exists (11 platforms in
    lib/seo/platform-content.ts). Undefined for the rest, which keep the
    templated three steps below.
  */
  const pc = platformContentFor(page.platformId);

  /*
    🔴 STRUCTURED DATA MUST DESCRIBE WHAT IS ON THE PAGE.

    When the platform has real mobile steps they are what the visitor reads, so
    they are what HowTo markup has to describe. Emitting the generic template
    here while rendering the specific steps below would be markup that does not
    match its page — the exact thing Google's structured-data policy prohibits,
    and the same standard that got the fabricated `aggregateRating` removed.
  */
  const howToSource = pc?.mobileSteps?.length ? pc.mobileSteps : steps;
  const howToLd = {
    "@context": "https://schema.org",
    "@type": "HowTo",
    name: `How to download ${page.brand} ${page.thing}`,
    step: howToSource.map((s, i) => ({
      "@type": "HowToStep",
      position: i + 1,
      name: s.title,
      text: s.text,
    })),
  };

  return (
    <>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd([softwareLd, faqLd, breadcrumbLd, howToLd]),
        }}
      />
      <SiteHeader />
      <main>
        {/*
          Visible breadcrumb, matching `breadcrumbLd` above (owner, 2026-08-16
          SEO audit) — this page emitted BreadcrumbList JSON-LD with nothing
          on screen for it to describe, which is a structured-data/visible-
          content mismatch (see lib/discovery/schema.ts's own warning on this
          exact failure mode). One trail, same two stops, both places.
        */}
        <nav
          aria-label="Breadcrumb"
          className="container max-w-5xl pt-6 sm:pt-8"
        >
          <ol className="flex items-center gap-2 text-sm text-muted-foreground">
            <li>
              <Link href="/" className="transition hover:text-foreground">
                Home
              </Link>
            </li>
            <li aria-hidden>/</li>
            <li aria-current="page" className="text-foreground">
              {page.brand}
            </li>
          </ol>
        </nav>

        {/* Plain white since 2026-12-05 (owner: "remove all color hero … professional premium, simple and classic") —
            the brand gradient and its scrim are gone; the platform's icon in the pill still says where you are. */}
        <section className="pb-12 pt-8 sm:pt-14">
          <div className="container max-w-5xl">
            <div>
              <div className="flex flex-col items-center text-center">
                <span className="inline-flex items-center gap-2 rounded-full border border-frenz-line px-3.5 py-1.5 text-[13px] font-medium text-foreground/80">
                  {Icon ? <Icon className="h-3.5 w-3.5" /> : null}
                  {page.brand} downloader
                </span>
                <h1 className="mt-6 max-w-3xl text-balance font-brand text-[2.4rem] font-bold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-[3.6rem]">
                  {page.h1}
                </h1>
                <p className="mt-5 max-w-xl text-pretty text-[17px] leading-relaxed text-foreground/70 sm:text-[18px]">
                  {page.tagline}
                </p>

                {/*
                  THE LANDING'S OWN TOOL (owner, 2026-10-29: "the card and placeholder should be shared with the landing
                  page"): the same white card, DownloadBox and batch card as features/downloads/download-page-core.tsx —
                  shared components, not a look-alike, so the paste box, its placeholder and the plan badge ("FREE" for a
                  free member) can never drift from the landing again.
                */}
                <div className="frenz-ui -mx-4 mt-10 w-[calc(100%+2rem)] scroll-mt-24 text-left text-frenz-ink sm:mx-0 sm:w-full sm:max-w-3xl" id="download">
                  {/* the service-status warning, right above the paste box (features/downloads/service-notice.tsx) */}
                  {landing.serviceNoticeEnabled ? <ServiceNotice className="mb-3" /> : null}
                  {/* the paste box is plain white (owner, 2026-11-27) */}
                  <Card as="section" raised aria-label="Download a link" className="rounded-[22px] p-2 sm:rounded-[26px] sm:p-3.5">
                    <DownloadBox surface="frenz" multiLink={publicMultiLinkConfig(multiLink)} />
                  </Card>
                  <MultiLinkButton config={publicMultiLinkConfig(multiLink)} surface="frenz" className="mt-3" />
                </div>

                <p className="mt-5 text-sm text-muted-foreground">
                  Free · your first download needs no account · iPhone, Android &amp; PC
                </p>
                {/* the rights notice under the tool (owner, 2026-10-29) */}
                <RightsNotice className="mt-2 max-w-xl text-muted-foreground" />
              </div>
            </div>
            <DownloadDisclaimer variant="card" className="mt-6" />
          </div>
        </section>

        {/*
          ═══════════════════════════════════════════════════════════════════
           THE PLATFORM'S OWN WALKTHROUGH — PHONE AND DESKTOP SEPARATELY.
          ═══════════════════════════════════════════════════════════════════

          `lib/seo/platform-content.ts` has carried real, hand-written
          `mobileSteps` and `desktopSteps` for eleven platforms and NOTHING
          rendered them — the page showed a generic three-step template
          instead. That was the single largest pool of genuinely original,
          already-written content on the site sitting unused.

          It also closes the loop on the device-variant merge (2026-09-02): the
          case for removing `-for-iphone` / `-for-android` / `-for-pc` was that
          per-device guidance "belongs ON the platform page rather than being
          the entire justification for three more URLs". This is where it now
          lives, which is what makes that argument true rather than merely
          stated.

          Falls back to the templated steps for platforms without written
          content, so no page loses a section.
        */}
        {pc ? (
          <section className="border-t border-border/60 py-16 sm:py-20">
            <div className="container max-w-5xl">
              <h2 className="mb-3 text-center text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                How to download {page.brand} {page.thing}
              </h2>
              <p className="mx-auto mb-10 max-w-2xl text-center text-sm text-muted-foreground">
                The steps differ slightly between the {page.brand} app on a phone and the website on a
                computer, so both are below.
              </p>

              <div className="grid gap-8 lg:grid-cols-2">
                <div>
                  <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    <Smartphone className="h-4 w-4" aria-hidden /> On iPhone or Android
                  </h3>
                  <ol className="space-y-3">
                    {pc.mobileSteps.map((s, i) => (
                      <li key={s.title} className={`rounded-[22px] p-5 ${NEU_RAISED}`}>
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                          {i + 1}
                        </span>
                        <h4 className="mt-3 font-semibold">{s.title}</h4>
                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                      </li>
                    ))}
                  </ol>
                </div>

                <div>
                  <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                    <Monitor className="h-4 w-4" aria-hidden /> On a computer
                  </h3>
                  <ol className="space-y-3">
                    {pc.desktopSteps.map((s, i) => (
                      <li key={s.title} className={`rounded-[22px] p-5 ${NEU_RAISED}`}>
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-sm font-bold text-muted-foreground">
                          {i + 1}
                        </span>
                        <h4 className="mt-3 font-semibold">{s.title}</h4>
                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* What this tool actually does for THIS platform — resolutions,
                  formats, what it will and will not attempt. */}
              {pc.features.length > 0 ? (
                <div className="mt-12">
                  <h3 className="mb-5 text-center text-lg font-semibold">
                    What the {page.brand} downloader handles
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {pc.features.map((ft) => (
                      <div key={ft.title} className={`rounded-[22px] p-5 ${NEU_RAISED}`}>
                        <h4 className="text-sm font-semibold">{ft.title}</h4>
                        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{ft.text}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : (
        /* How it works — the templated fallback, for platforms without their
           own written walkthrough. */
        <section className="border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-5xl">
            <h2 className="mb-10 text-center text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              How to download {page.brand} {page.thing}
            </h2>
            <ol className="grid gap-5 sm:grid-cols-3">
              {steps.map((s, i) => (
                <li
                  key={s.title}
                  className={`rounded-[22px] p-6 ${NEU_RAISED}`}
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {s.text}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>
        )}

        {/* SEO content + benefits */}
        <section className="border-t border-border/60 py-16 sm:py-20">
          <div className="container grid max-w-5xl gap-12 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-4">
              <h2 className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                The free {page.primaryKeyword} that just works
              </h2>
              {page.about.map((p) => (
                <p key={p.slice(0, 28)} className="leading-relaxed text-muted-foreground">
                  {p}
                </p>
              ))}

              <div className={`!mt-8 grid gap-4 rounded-[22px] p-6 sm:grid-cols-2 ${NEU_RAISED}`}>
                <Compat icon={Smartphone} label="iPhone & iPad" />
                <Compat icon={Smartphone} label="Android phones" />
                <Compat icon={Monitor} label="Windows PC" />
                <Compat icon={Laptop} label="Mac & Linux" />
              </div>
            </div>

            <div className="space-y-3">
              {page.benefits.map((b) => (
                <div
                  key={b.title}
                  className={`rounded-[22px] p-5 ${NEU_RAISED}`}
                >
                  <h3 className="flex items-center gap-2 font-semibold">
                    <Zap className="h-4 w-4 text-primary" /> {b.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    {b.text}
                  </p>
                </div>
              ))}
              <div className={`rounded-[22px] p-5 ${NEU_RAISED}`}>
                <h3 className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-primary" /> Safe & private
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  No account to hack, no files stored on our servers, and every
                  transfer is encrypted. We only download public content you have
                  the right to save.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section className="border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-3xl">
            <div className="mb-10 text-center">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1 text-xs font-medium text-muted-foreground">
                <CircleHelp className="h-3 w-3" /> FAQ
              </span>
              <h2 className="mt-4 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                {page.brand} downloader — questions
              </h2>
            </div>
            <div className="space-y-3">
              {page.faqs.map((ff) => (
                <details
                  key={ff.q}
                  className={`group rounded-[22px] p-5 open:shadow-card sm:p-6 ${NEU_RAISED}`}
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                    {ff.q}
                    <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
                    {ff.a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <RecommendedTools
          placement="download_result"
          title="Recommended tools"
          subtitle="Useful picks for creators and developers."
          className="container max-w-5xl border-t border-border/60 py-16 sm:py-20"
        />

        <RelatedLinks slug={page.slug} />
        {/*
          The platform grid, and the `#platforms` anchor the "Browse all
          supported platforms" button under the Download button targets.

          It was on the home page, the blog and the topic pillars but NOT here —
          so on the ~148 downloader pages that button pointed at an id that did
          not exist and did nothing when clicked. Caught by driving the page
          rather than by reading it: the anchor is valid HTML either way.

          `currentSlug` drops the page's own entry from the grid, so it never
          links to itself.
        */}
        <DownloaderLinks currentSlug={page.slug} heading="Every supported platform" onDownloadSite />
      </main>
      <SiteFooter />
    </>
  );
}

function Compat({
  icon: Icon,
  label,
}: {
  icon: typeof Smartphone;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <Icon className="h-4 w-4 text-primary" />
      <span className="font-medium">{label}</span>
    </div>
  );
}
