import { ArrowUpRight, ClipboardPaste, Download, Film, Images, Laptop, Layers, Link2, Monitor, Music, Plus, Scale, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import type { Metadata } from "next";

import Link from "@/features/subsite/link";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { RightsNotice } from "@/components/legal/rights-notice";
import { DownloaderLinks } from "@/components/seo/downloader-links";
import { ClosingCta, DownloadSiteFooter, DownloadSiteHeader, GUIDE_LINKS, SIGN_IN } from "@/features/download-site/chrome";
import { DownloadHero, StepsWave, StudioHeading } from "@/features/download-site/studio";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { DownloadBox } from "@/features/downloads/download-box";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { Card } from "@/features/frenz-ui/primitives";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { DOWNLOAD_SITE_URL, MAIN_SITE_URL } from "@/lib/download-site/site";
import { getMultiLinkSettings, publicMultiLinkConfig } from "@/lib/downloads/multi-link";
import { getLandingSettings } from "@/lib/landing/settings";
import { CRITICAL_CSS as DOWNLOADER_CSS } from "@/lib/perf/critical/downloader";
import { jsonLd } from "@/lib/seo/json-ld";
import { getPrimaryPages } from "@/lib/seo/seo-pages";

/*
  download.frenzsave.com — the downloader on its own (owner, 2026-12-05: "with a paste box that lets anonymous users
  download too but with the limit to sign in … well explained for Google search and well organised FAQ").

  THE REAL TOOL: the same white card, DownloadBox and Multi-Link button as frenzsave.com's landing and every platform
  page — not a look-alike. A guest's first download needs no account; the next opens "Sign in to keep downloading",
  which continues on frenzsave.com (features/downloads/guest-sign-in-trigger.tsx on this host).

  Static (no cookie, no request data); the two settings reads are cached and follow the admin's switches. Every claim
  below is what the product does: the FAQ is this site's own and says the guest limit plainly (frenzsave.com's older
  landing FAQ still says "no account required").
*/
export const dynamic = "force-static";

const TITLE = "Free Video Downloader — TikTok, Instagram, Snapchat & More | Frenzsave";
const DESCRIPTION =
  "Download videos, photos and audio from TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Telegram and more. Free, in your browser, on iPhone, Android and PC.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: { type: "website", url: "/", title: TITLE, description: DESCRIPTION },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION },
};

const STEPS = [
  { icon: Link2, title: "Copy the link", text: "In TikTok, Instagram, Snapchat or any supported app, tap Share and Copy link. On a computer, copy the address from the browser bar." },
  { icon: ClipboardPaste, title: "Paste it here", text: "Paste the link in the box above. Frenzsave finds the video, photos or audio in the post and shows you a preview." },
  { icon: Download, title: "Choose and save", text: "Pick the quality or audio only, then tap Download. The file saves to your phone or computer." },
];

const FAQ_GROUPS: { id: string; title: string; items: { q: string; a: string }[] }[] = [
  {
    id: "faq-using",
    title: "Using the downloader",
    items: [
      { q: "How do I download a video with Frenzsave?", a: "Copy the post's link from the app or website, paste it in the box at the top of this page and tap Download. Choose the quality, or audio only, and the file saves to your device." },
      { q: "Which platforms can I download from?", a: "TikTok, Instagram, Snapchat, Facebook, X (Twitter), Pinterest, Telegram, Reddit, Vimeo, LinkedIn and Threads. Each has its own page with steps for phones and computers." },
      { q: "Do I need to install an app?", a: "No. Frenzsave works in the browser on iPhone, iPad, Android, Windows, Mac and Linux. You can add it to your home screen if you want it one tap away." },
      { q: "Where do my downloads go?", a: "On a phone, to your Downloads or Files, and from there to your gallery. On a computer, to your Downloads folder. Each platform page explains it for that platform." },
    ],
  },
  {
    id: "faq-account",
    title: "Free use and signing in",
    items: [
      { q: "Is Frenzsave free?", a: "Yes. Your first download needs no account at all. After that, sign in with a free Frenzsave account to keep downloading." },
      { q: "Why do I need to sign in after my first download?", a: "A free account keeps the service fair for everyone and lets you keep your downloads in your History on any device. Signing in takes a few seconds with Google, X or your email, and your download carries on straight away." },
      { q: "Is there a limit for free accounts?", a: "Free accounts download every day within a fair-use limit. If you need more, Frenzsave's plans raise it, and the app tells you when you reach it." },
    ],
  },
  {
    id: "faq-quality",
    title: "Quality and formats",
    items: [
      { q: "What quality can I download?", a: "Up to the best quality the post offers, including HD and 4K where the source has it. You choose the resolution before you save." },
      { q: "Can I download just the audio?", a: "Yes. Choose the Audio option in the preview to save the sound as an MP3." },
      { q: "Can I save photos and slideshows?", a: "Yes. Photo posts, carousels and TikTok photo slideshows save as images, every picture in the post." },
    ],
  },
  {
    id: "faq-safety",
    title: "Safety and the law",
    items: [
      { q: "Is it safe to use?", a: "Yes. Frenzsave never asks for your social media password, files are sent over an encrypted connection, and we don't keep a copy of what you save." },
      { q: "Is downloading videos legal?", a: "The tool is legal. You are responsible for saving only content you own or have permission to keep, and for respecting copyright law and each platform's terms. Our Terms of Service and Copyright (DMCA) pages explain how we handle rights." },
      { q: "Is Frenzsave part of TikTok, Instagram or Snapchat?", a: "No. Frenzsave is independent and is not affiliated with, endorsed by or sponsored by any platform named on this site." },
    ],
  },
];

export default async function DownloadSiteHome() {
  const [multiLink, landing] = await Promise.all([getMultiLinkSettings(), getLandingSettings()]);
  const ml = publicMultiLinkConfig(multiLink);
  const platforms = getPrimaryPages();

  const CAN_SAVE = [
    { icon: Film, title: "Videos", text: "Reels, TikToks, Spotlight, posts and clips, in up to the best quality the post offers." },
    { icon: Images, title: "Photos and slideshows", text: "Every picture in a carousel or TikTok photo post." },
    { icon: Music, title: "Audio", text: "The sound of a video as an MP3." },
    ...(multiLink.enabled ? [{ icon: Layers, title: "Several links at once", text: "Multi-Link saves a batch of links in one go, within its daily limit." }] : []),
  ];

  const allFaq = FAQ_GROUPS.flatMap((g) => g.items);
  const graph = [
    { "@context": "https://schema.org", "@type": "WebSite", "@id": `${DOWNLOAD_SITE_URL}/#website`, url: DOWNLOAD_SITE_URL, name: "Frenzsave Download", publisher: { "@id": `${MAIN_SITE_URL}/#organization` } },
    {
      "@context": "https://schema.org",
      "@type": "WebApplication",
      name: "Frenzsave video downloader",
      url: DOWNLOAD_SITE_URL,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "iOS, Android, Windows, macOS, Linux",
      browserRequirements: "Requires a modern web browser",
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      description: DESCRIPTION,
    },
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: "How to download a video with Frenzsave",
      step: STEPS.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.text })),
    },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: allFaq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Supported platforms",
      itemListElement: platforms.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${DOWNLOAD_SITE_URL}/${p.slug}`, name: `${p.brand} downloader` })),
    },
  ];

  return (
    <>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(graph) }} />
      <DownloadSiteHeader overHero />
      <main>
        {/* ── The tool, on its rendered room (owner, 2026-12-12: emmanuelstudio's heroes, the text on top) ── */}
        <DownloadHero
          page="/"
          eyebrow="Free video downloader"
          icon={<Download aria-hidden />}
          title="Download videos, photos and audio from any link"
          lead="TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Telegram and more. Paste a link, choose the quality, save it. In your browser, on any phone or computer."
          notes={
            <>
              <p>Free · your first download needs no account · iPhone, Android &amp; PC</p>
              <RightsNotice className="mt-1.5 text-muted-foreground" />
            </>
          }
        >
          <div className="frenz-ui -mx-4 scroll-mt-24 text-left text-frenz-ink sm:mx-0" id="download">
            {landing.serviceNoticeEnabled ? <ServiceNotice className="mb-3" /> : null}
            <Card as="section" raised aria-label="Download a link" className="rounded-[22px] p-2 sm:rounded-[26px] sm:p-3.5">
              <DownloadBox surface="frenz" multiLink={ml} />
            </Card>
            <MultiLinkButton config={ml} surface="frenz" className="mt-3" />
          </div>
        </DownloadHero>
        <div className="container max-w-6xl">
          <DownloadDisclaimer variant="card" align="left" className="max-w-3xl" />
        </div>

        {/* ── How it works: the process line ── */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-24 py-20 sm:py-28">
          <div className="container max-w-6xl">
            <StudioHeading id="how-title" index="01" kicker="How it works" title="How to download a video in three steps" />
            <StepsWave steps={STEPS} />
          </div>
        </section>

        {/* ── What you can save: a word on the left, what it means on the right, ruled ── */}
        <section aria-labelledby="save-title" className="py-20 sm:py-28">
          <div className="container max-w-6xl">
            <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr] lg:items-end">
              <StudioHeading id="save-title" index="02" kicker="What you can save" title="Everything in the post, in the quality it has" />
              <p className="dls-rise max-w-md text-[16.5px] leading-relaxed text-muted-foreground lg:justify-self-end">
                Videos, every picture in a carousel, or just the sound. One link, and you choose what to keep.
              </p>
            </div>
            <ul className="dls-rule dls-hair dls-side mt-12">
              {CAN_SAVE.map((c) => (
                <li key={c.title} className="grid gap-3 py-8 sm:grid-cols-[1fr_1fr] sm:items-baseline sm:gap-10">
                  <h3 className="dls-big">{c.title}</h3>
                  <p className="flex max-w-md items-start gap-3 text-[16px] leading-relaxed text-muted-foreground">
                    <c.icon className="mt-1 h-5 w-5 shrink-0 text-frenz-violet" aria-hidden />
                    {c.text}
                  </p>
                </li>
              ))}
            </ul>
            <ul className="dls-rows mt-2 grid grid-cols-2 border-t border-border sm:grid-cols-4" aria-label="Works on">
              {[
                { icon: Smartphone, label: "iPhone & iPad" },
                { icon: Smartphone, label: "Android phones" },
                { icon: Monitor, label: "Windows PC" },
                { icon: Laptop, label: "Mac & Linux" },
              ].map((d) => (
                <li key={d.label} className="flex items-center gap-2.5 py-5 text-[15px] font-medium">
                  <d.icon className="h-4 w-4 text-frenz-violet" aria-hidden />
                  {d.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Free use, explained ── */}
        <section id="free" aria-labelledby="free-title" className="scroll-mt-24 py-20 sm:py-28">
          <div className="container grid max-w-6xl gap-10 lg:grid-cols-2 lg:gap-16">
            <StudioHeading
              id="free-title"
              index="03"
              kicker="Free to use"
              title="Free to use. Your first download needs no account."
              lead={
                <>
                  Try it right away: your first download needs no sign-up. To keep downloading, sign in with a free Frenzsave account. It takes a few seconds with Google, X or your email, and the
                  link you were saving carries on as soon as you are in.
                </>
              }
            />
            <div className="dls-rise self-end">
              <ul className="dls-rule dls-hair">
                <li className="flex gap-4 py-6">
                  <Download className="mt-0.5 h-5 w-5 shrink-0 text-frenz-violet" aria-hidden />
                  <span className="text-[15.5px] leading-relaxed">
                    <strong className="font-semibold">Before you sign in:</strong> your first download, start to finish, in any quality the post offers.
                  </span>
                </li>
                <li className="flex gap-4 py-6">
                  <UserRound className="mt-0.5 h-5 w-5 shrink-0 text-frenz-violet" aria-hidden />
                  <span className="text-[15.5px] leading-relaxed">
                    <strong className="font-semibold">With a free account:</strong> download every day within a fair-use limit, and keep your downloads in your History on any device.
                  </span>
                </li>
              </ul>
              <a href={SIGN_IN.href} className="mt-6 inline-flex min-h-[3rem] items-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-semibold text-background transition-opacity hover:opacity-90">
                Sign in free <ArrowUpRight className="h-4 w-4" aria-hidden />
              </a>
            </div>
          </div>
        </section>

        {/* ── Every platform (the grid every page carries) ── */}
        <DownloaderLinks
          heading="Choose your platform"
          onDownloadSite
          headingSlot={<StudioHeading className="mb-10" index="04" kicker="Platforms" title="Choose your platform" />}
        />

        {/* ── Guides: ruled rows ── */}
        <section aria-labelledby="guides-title" className="py-20 sm:py-28">
          <div className="container max-w-6xl">
            <StudioHeading id="guides-title" index="05" kicker="Guides" title="Download guides, step by step" />
            <ul className="dls-rule dls-rows mt-12 grid sm:grid-cols-2 sm:gap-x-10 lg:grid-cols-3">
              {GUIDE_LINKS.map((g) => (
                <li key={g.href} className="border-b border-border">
                  <Link href={g.href} className="group flex min-h-[3.75rem] items-center justify-between gap-3 py-4 text-[15px] font-medium transition-colors hover:text-frenz-violet">
                    {g.label}
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-frenz-violet" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Safe and responsible ── */}
        <section aria-labelledby="safe-title" className="py-20 sm:py-28">
          <div className="container max-w-6xl">
            <StudioHeading index="06" kicker="Safety" title="Safe, private, and yours to use well" />
            <div className="dls-rule dls-rows mt-12 grid gap-10 pt-10 sm:grid-cols-2 sm:gap-16">
              <div>
                <h3 id="safe-title" className="flex items-center gap-2.5 font-brand text-[1.5rem] font-bold tracking-[-0.03em]">
                  <ShieldCheck className="h-5 w-5 text-frenz-violet" aria-hidden /> Safe and private
                </h3>
                <p className="mt-3 max-w-md text-[15.5px] leading-relaxed text-muted-foreground">We never ask for your social media password, every transfer is encrypted, and we don&apos;t keep a copy of what you save.</p>
              </div>
              <div>
                <h3 className="flex items-center gap-2.5 font-brand text-[1.5rem] font-bold tracking-[-0.03em]">
                  <Scale className="h-5 w-5 text-frenz-violet" aria-hidden /> Use it responsibly
                </h3>
                <p className="mt-3 max-w-md text-[15.5px] leading-relaxed text-muted-foreground">
                  Save only content you own or have permission to keep. Read our{" "}
                  <a href={`${MAIN_SITE_URL}/terms`} className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                    Terms of Service
                  </a>
                  ,{" "}
                  <a href={`${MAIN_SITE_URL}/privacy`} className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                    Privacy Policy
                  </a>{" "}
                  and{" "}
                  <a href={`${MAIN_SITE_URL}/dmca`} className="font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground">
                    Copyright (DMCA)
                  </a>{" "}
                  policy.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── FAQ, in groups, ruled ── */}
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-24 py-20 sm:py-28">
          <div className="container grid max-w-6xl gap-10 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div className="lg:sticky lg:top-24 lg:self-start">
              <StudioHeading id="faq-title" index="07" kicker="Questions" title="Frequently asked questions" />
            </div>
            <div>
              {FAQ_GROUPS.map((g, gi) => (
                <div key={g.id} className={gi ? "mt-12" : ""}>
                  <h3 id={g.id} className="text-[12px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                    {g.title}
                  </h3>
                  <div className="dls-rule dls-hair dls-rows mt-4">
                    {g.items.map((f) => (
                      <details key={f.q} className="group py-1">
                        <summary className="flex min-h-[3.5rem] cursor-pointer list-none items-center justify-between gap-4 py-3 text-[16.5px] font-medium [&::-webkit-details-marker]:hidden">
                          {f.q}
                          <Plus className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-45" aria-hidden />
                        </summary>
                        <p className="max-w-2xl pb-5 text-[15.5px] leading-relaxed text-muted-foreground">{f.a}</p>
                      </details>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <div className="container max-w-6xl">
          <ClosingCta body="Paste a link from any supported app. Your first download needs no account." />
        </div>
      </main>
      <DownloadSiteFooter />
    </>
  );
}
