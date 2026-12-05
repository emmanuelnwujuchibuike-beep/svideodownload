import { ArrowRight, ChevronDown, ClipboardPaste, Download, Film, Images, Laptop, Layers, Link2, Monitor, Music, Scale, ShieldCheck, Smartphone, UserRound } from "lucide-react";
import type { Metadata } from "next";

import Link from "@/features/subsite/link";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { RightsNotice } from "@/components/legal/rights-notice";
import { DownloaderLinks } from "@/components/seo/downloader-links";
import { ClosingCta, DownloadSiteFooter, DownloadSiteHeader, GUIDE_LINKS, SIGN_IN } from "@/features/download-site/chrome";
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

  const card = "rounded-[22px] border border-border/70 bg-card p-5";

  return (
    <>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="downloader" css={DOWNLOADER_CSS} />
      <LateStylesheet sheet="entry" />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(graph) }} />
      <DownloadSiteHeader />
      <main>
        {/* ── The tool ── */}
        <section className="relative overflow-hidden pb-12 pt-8 sm:pt-12">
          <div className="container max-w-5xl">
            <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-blue-600 via-violet-600 to-purple-600 px-5 py-12 shadow-elevated sm:px-10 sm:py-14">
              <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/20" />
              <div className="relative flex flex-col items-center text-center">
                <span className="mb-6 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-sm font-semibold text-white ring-1 ring-inset ring-white/25">
                  <Download className="h-4 w-4" aria-hidden /> Free video downloader
                </span>
                <h1 className="max-w-3xl text-balance text-[2.2rem] font-extrabold leading-[1.08] tracking-[-0.03em] text-white sm:text-5xl lg:text-[3.4rem]">
                  Download videos, photos and audio from any link
                </h1>
                <p className="mt-5 max-w-xl text-pretty text-lg leading-relaxed text-white/85">
                  TikTok, Instagram, Snapchat, Facebook, X, Pinterest, Telegram and more. Paste a link, choose the quality, save it. In your browser, on any phone or computer.
                </p>
                <div className="frenz-ui mt-10 w-full max-w-2xl scroll-mt-24 text-left text-frenz-ink" id="download">
                  {landing.serviceNoticeEnabled ? <ServiceNotice className="mb-3" /> : null}
                  <Card as="section" raised aria-label="Download a link" className="rounded-[26px] p-3.5">
                    <DownloadBox surface="frenz" multiLink={ml} />
                  </Card>
                  <MultiLinkButton config={ml} surface="frenz" className="mt-3" />
                </div>
                <p className="mt-5 text-sm text-white/80">Free · your first download needs no account · iPhone, Android &amp; PC</p>
                <RightsNotice className="mt-2 max-w-xl text-white/85" />
              </div>
            </div>
            <DownloadDisclaimer variant="card" className="mt-4" />
          </div>
        </section>

        {/* ── How it works ── */}
        <section id="how" aria-labelledby="how-title" className="scroll-mt-24 border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-5xl">
            <h2 id="how-title" className="text-center text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              How to download a video in three steps
            </h2>
            <ol className="mt-10 grid gap-5 sm:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className={card}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{i + 1}</span>
                  <h3 className="mt-4 flex items-center gap-2 font-semibold">
                    <s.icon className="h-4 w-4 text-primary" aria-hidden /> {s.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ── What you can save ── */}
        <section aria-labelledby="save-title" className="border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-5xl">
            <h2 id="save-title" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              What you can save
            </h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {CAN_SAVE.map((c) => (
                <li key={c.title} className={card}>
                  <c.icon className="h-5 w-5 text-primary" aria-hidden />
                  <h3 className="mt-3 font-semibold">{c.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{c.text}</p>
                </li>
              ))}
            </ul>
            <div className="mt-6 grid gap-4 rounded-[22px] border border-border/70 bg-card p-6 sm:grid-cols-4">
              {[
                { icon: Smartphone, label: "iPhone & iPad" },
                { icon: Smartphone, label: "Android phones" },
                { icon: Monitor, label: "Windows PC" },
                { icon: Laptop, label: "Mac & Linux" },
              ].map((d) => (
                <div key={d.label} className="flex items-center gap-2.5 text-sm">
                  <d.icon className="h-4 w-4 text-primary" aria-hidden />
                  <span className="font-medium">{d.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Free use, explained ── */}
        <section id="free" aria-labelledby="free-title" className="scroll-mt-24 border-t border-border/60 py-16 sm:py-20">
          <div className="container grid max-w-5xl gap-6 lg:grid-cols-2">
            <div>
              <h2 id="free-title" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
                Free to use. Your first download needs no account.
              </h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">
                Try it right away: your first download needs no sign-up. To keep downloading, sign in with a free Frenzsave account. It takes a few seconds with Google, X or your email, and the
                link you were saving carries on as soon as you are in.
              </p>
            </div>
            <ul className="space-y-3">
              <li className={`flex gap-3 ${card}`}>
                <Download className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span className="text-sm leading-relaxed">
                  <strong className="font-semibold">Before you sign in:</strong> your first download, start to finish, in any quality the post offers.
                </span>
              </li>
              <li className={`flex gap-3 ${card}`}>
                <UserRound className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <span className="text-sm leading-relaxed">
                  <strong className="font-semibold">With a free account:</strong> download every day within a fair-use limit, and keep your downloads in your History on any device.
                </span>
              </li>
              <li>
                <a href={SIGN_IN.href} className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-full bg-foreground px-5 text-sm font-semibold text-background">
                  Sign in free <ArrowRight className="h-4 w-4" aria-hidden />
                </a>
              </li>
            </ul>
          </div>
        </section>

        {/* ── Every platform (the grid every page carries) ── */}
        <DownloaderLinks heading="Choose your platform" onDownloadSite />

        {/* ── Guides ── */}
        <section aria-labelledby="guides-title" className="border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-5xl">
            <h2 id="guides-title" className="text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Download guides
            </h2>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {GUIDE_LINKS.map((g) => (
                <li key={g.href}>
                  <Link href={g.href} className="flex min-h-[3.5rem] items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm font-semibold transition hover:border-foreground/20">
                    {g.label}
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* ── Safe and responsible ── */}
        <section aria-labelledby="safe-title" className="border-t border-border/60 py-16 sm:py-20">
          <div className="container grid max-w-5xl gap-4 sm:grid-cols-2">
            <div className={card}>
              <h2 id="safe-title" className="flex items-center gap-2 text-lg font-semibold">
                <ShieldCheck className="h-5 w-5 text-primary" aria-hidden /> Safe and private
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">We never ask for your social media password, every transfer is encrypted, and we don&apos;t keep a copy of what you save.</p>
            </div>
            <div className={card}>
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <Scale className="h-5 w-5 text-primary" aria-hidden /> Use it responsibly
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Save only content you own or have permission to keep. Read our{" "}
                <a href={`${MAIN_SITE_URL}/terms`} className="font-medium text-primary hover:underline">
                  Terms of Service
                </a>
                ,{" "}
                <a href={`${MAIN_SITE_URL}/privacy`} className="font-medium text-primary hover:underline">
                  Privacy Policy
                </a>{" "}
                and{" "}
                <a href={`${MAIN_SITE_URL}/dmca`} className="font-medium text-primary hover:underline">
                  Copyright (DMCA)
                </a>{" "}
                policy.
              </p>
            </div>
          </div>
        </section>

        {/* ── FAQ, in groups ── */}
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-24 border-t border-border/60 py-16 sm:py-20">
          <div className="container max-w-3xl">
            <h2 id="faq-title" className="text-center text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
              Frequently asked questions
            </h2>
            {FAQ_GROUPS.map((g) => (
              <div key={g.id} className="mt-10">
                <h3 id={g.id} className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                  {g.title}
                </h3>
                <div className="mt-3 space-y-3">
                  {g.items.map((f) => (
                    <details key={f.q} className="group rounded-[22px] border border-border/70 bg-card p-5 open:shadow-card">
                      <summary className="flex min-h-[2.75rem] cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                        {f.q}
                        <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-300 group-open:rotate-180" aria-hidden />
                      </summary>
                      <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{f.a}</p>
                    </details>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="container max-w-5xl">
          <ClosingCta body="Paste a link from any supported app. Your first download needs no account." />
        </div>
      </main>
      <DownloadSiteFooter />
    </>
  );
}
