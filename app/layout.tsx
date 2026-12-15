import type { Metadata, Viewport } from "next";
import { HERO_BOOT_JS } from "@/features/downloads/hero-rotation";
import { FOUNDER } from "@/config/about";
import { AUDIO_SESSION_BOOT_JS } from "@/lib/media/audio-session";
/*
  Self-hosted, not next/font/google (2026-12-14): the Google loader downloads
  every face from fonts.gstatic.com during `next build`, and one bad answer to
  the CI runner failed the whole deploy ("An error occurred in next/font").
  These are the exact latin files Google serves, committed in app/_fonts (private folder, never a route), so the
  build never touches the network for fonts. Same output: next/font still
  hashes, self-hosts and sizes the fallback for each file.
*/
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { ThemeCacheSync } from "@/components/theme-cache-sync";
import { ThemeProvider } from "@/components/theme-provider";
import { BootHead, BootSplash, ThemeBootScript } from "@/features/app-shell/boot-splash";
import { DeferredShell } from "@/features/app-shell/deferred-shell";
import { AppBottomAd } from "@/features/monetization/app-bottom-ad";
import { PendingTapScript } from "@/features/app-shell/pending-tap";
import { LocaleBootScript } from "@/components/i18n/locale-boot-script";
import { A11yBootScript, A11yColorFilters } from "@/components/a11y/a11y-boot-script";
// import { AssistantWidget } from "@/features/assistant/assistant-widget"; // temporarily removed — re-add later
import { VerificationTags } from "@/features/monetization/adsense-site-script";
import { GoogleTag } from "@/features/monetization/google-tag";
import { MonetagScript } from "@/features/monetization/monetag-script";
import { DEFAULT_LOCALE, getLocale, isRtl } from "@/lib/i18n/locales";
import { jsonLd } from "@/lib/seo/json-ld";
import { SHARE_DESCRIPTION, SHARE_TITLE } from "@/lib/seo/share";
import { SITE_URL as siteUrl } from "@/lib/site";

/*
  NO stylesheet here any more (2026-10-27). The root layout used to import globals.css, which put the WHOLE app's
  stylesheet (455 kB, 67 kB gzipped) in front of the landing's first paint. Each route group now brings its own:
  (marketing) → app/entry.css (the same sheet, compiled for just what it can reach), every other group → globals.css.
  lib/perf/css-entry.test.ts fails if a page ends up with neither.
*/

/*
 * Inter — restored 2026-07-19.
 *
 * History: Inter → Plus Jakarta Sans (`d1016da`, 2026-07-10) on the ask for "a
 * premium human font like snapchat and tiktok font". Reverted on the owner's
 * follow-up: Plus Jakarta's rounded, wide-aperture geometry reads informal at UI
 * sizes, which is the "unprofessional" they were pointing at.
 *
 * Why Inter is also the right answer to "use the Snapchat font": Snapchat's is
 * Graphik (Commercial Type). It is proprietary — a basic single-style web licence
 * starts around $50 and the full collection is ~$1,500, priced per monthly unique
 * visitor, so it cannot simply be dropped into a public repo. Inter is the closest
 * freely-licensed match (commonly cited at ~88% similarity) and shares Graphik's
 * whole design intent: Christian Schwartz called Graphik "emphatically vanilla",
 * a sans whose job is to not be noticed, and Inter occupies exactly that territory
 * in the open-source world.
 *
 * So both halves of the request — "restore the previous font" and "use the
 * Snapchat font" — converge on Inter.
 *
 * Wired through the same `--font-sans` variable, so every surface inherits it via
 * Tailwind's `font-sans` with no per-component change.
 */
const displaySans = localFont({ src: "./_fonts/inter-var-latin.woff2", weight: "100 900", variable: "--font-sans", display: "swap" });

/**
 * The BRAND face — used only for the "Frenz" / "Frenzsave" wordmark in the top
 * header (owner, 2026-08-23: "make the frenz and frenzsave brand text at the top
 * header of the pages to be in a decorative stylish font").
 *
 * ── Why Outfit, and why only one weight ───────────────────────────────────────
 * Inter is deliberately a face that is not meant to be noticed (see its note
 * above) — exactly wrong for a wordmark, which is the one place on the page that
 * should be. Outfit is a geometric display sans: distinctly styled next to
 * Inter, still legible at 17px, and it does not read as a novelty font, which
 * matters on a product that carries a payment flow. Only `700` ships, because
 * the wordmark is the only thing that uses it and every extra weight is a
 * separate file.
 *
 * ── Protecting the budget it sits on ──────────────────────────────────────────
 * This is a NEW font file on a page held to a 275 kB gzipped ceiling and an LCP
 * target under 1.6s, so both of its risky defaults are turned off:
 *
 *  • `display: "swap"` — the wordmark paints immediately in Inter and swaps when
 *    Outfit lands. It never blocks first paint. A brand mark is the one string
 *    where a brief fallback is genuinely harmless; nobody fails to recognise it.
 *  • `preload: false` — a preload would put this font in the first wave,
 *    competing for bandwidth with the LCP element on every single page. The
 *    wordmark is small and already legible in the fallback, so it can wait.
 *    This is the same trade the landing perf work made for the ad scripts.
 */
/*
 * 2026-12-12: + 300. The download site's headlines and the welcome notebook set their second line light, emmanuelstudio's
 * two-weight headline (owner: "same design style"). A separate file, fetched only by a page that draws light Outfit text —
 * no other page pays for it; `swap` and no preload, as above.
 */
const brandDisplay = localFont({
  /* Google serves Outfit 300 and 700 as one variable file, declared twice. */
  src: [
    { path: "./_fonts/outfit-var-latin.woff2", weight: "300", style: "normal" },
    { path: "./_fonts/outfit-var-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-brand",
  display: "swap",
  preload: false,
});

/*
  The Frenz screens' faces (design/*.dc.html, 2026-10-18): Sora for headings,
  Hanken Grotesk for body. Variable fonts, so one file each whatever the weight.
  `preload: false` for the same reason as Outfit above: a file is only fetched by
  a page whose text actually uses it (`font-heading` / `font-body`, scoped by
  `.frenz-ui`), so the landing and every other page pay nothing for them. The
  default `adjustFontFallback` sizes the fallback to the face, so the swap does
  not shift the layout.
*/
const frenzHeading = localFont({ src: "./_fonts/sora-var-latin.woff2", weight: "100 800", variable: "--font-heading", display: "swap", preload: false });
const frenzBody = localFont({ src: "./_fonts/hanken-grotesk-var-latin.woff2", weight: "100 900", variable: "--font-body", display: "swap", preload: false });
/*
  The Home hero's H1 (owner, 2026-10-18: "use a different font, more unique and
  premium"): Bricolage Grotesque, ONE static weight (800) and Latin only, so it is
  a single small file — "everything must be light weight". Only `font-display`
  text fetches it.
*/
const frenzDisplay = localFont({ src: "./_fonts/bricolage-grotesque-latin.woff2", weight: "800", variable: "--font-display", display: "swap", preload: false });

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ISR — 🔴 A CLOCK ON THE ROOT LAYOUT IS A CLOCK ON THE WHOLE SITE
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * This was `60`, to let the global footer's admin-managed Recommended Tools go
 * live without a redeploy. What it actually bought, found on the bill
 * 2026-10-04 ($20 of included credit gone with 14 days left in the cycle):
 *
 * Next uses the LOWEST `revalidate` in the tree, so this one number governed
 * EVERY static page under it — the landing, 39 SEO pages, academy, blog, help,
 * learn, topics, trust. Each of them re-rendered on the server at most a minute
 * after any request and rewrote its cache entry, which bills four lines at
 * once: ISR Writes, Fast Origin Transfer (the fresh HTML + RSC payload pushed
 * origin → edge), Fluid Active CPU (the render) and Observability Events (the
 * invocation). Crawlers alone kept that spinning around the clock, so the
 * largest items on the bill were pages nobody had opened. `Function
 * Invocations` — the line real visitors cause — was $1.13 of $28.54.
 *
 * 🔴 Freshness here is an EVENT, not a clock: the only thing that can change
 * this chrome is an admin pressing Save, and that already calls
 * `revalidatePath("/", "layout")` (app/api/admin/landing/route.ts,
 * app/api/admin/platform-status/route.ts) — which drops every page under this
 * layout in one call. So a save is still live within seconds, and the daily
 * window below is only the backstop for a cache that was never invalidated.
 *
 * A page that genuinely needs to be fresher sets its own smaller value; it then
 * pays for itself alone instead of billing the whole catalogue.
 * See the standing rule: never ship an implementation that consumes while
 * nobody is looking.
 */
export const revalidate = 86400;


export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  /*
    🔴 REFRAMED 2026-09-02 (owner: "minimis the word downloader in the landing
    page, instead use save and reuse, so they dont flag it as a pure
    downloader").

    The title keeps "Save Videos" — that is the search intent people actually
    have, and throwing it away would cost real traffic for no policy gain — but
    it now leads with what the product IS rather than with its category. That is
    not a softening exercise: Frenzsave genuinely has a feed, Reels, Sounds,
    Collections and a Creator Studio, so "save, organise and reuse" describes it
    more completely than "downloader" ever did.

    ── The keywords list is GONE, and that costs nothing ────────────────────
    Google has ignored the keywords meta for ranking since 2009. What it still
    does is sit in the HTML where a human policy reviewer reads it — and
    "tiktok downloader, no watermark, video downloader, instagram downloader,
    linkedin downloader, mp4 download, mp3 download" is a keyword-stuffed list
    that reads as exactly the thing we are trying not to look like. Removing it
    loses no ranking signal and removes a bad one.

    ⚠️ TRADE-OFF, stated rather than buried: the old title led with "Download
    Videos Online Free", which is a high-intent phrase. This wording is a
    deliberate exchange of some of that directness for a broader, more accurate
    description of the product. Worth watching in Search Console.
  */
  /*
    2026-10-07 (owner, with a screenshot of the old preview: "change it from this
    old description and features and use what I told you"): the page's own title
    and description now say what Frenzsave is today, in the owner's words — the
    same text as every link preview below.
  */
  title: {
    default: SHARE_TITLE,
    template: "%s · Frenzsave",
  },
  description: SHARE_DESCRIPTION,
  /*
    🔴 No `alternates.canonical` and no `openGraph.url` here any more (owner, 2026-10-29: "/glossary, /topics,
    /about and others currently point to the homepage"). A root default is inherited by EVERY page that does not set
    its own, so "/" here made those pages declare the homepage as their canonical and share URL. Each public page
    now sets its own (lib/seo/page-metadata.ts → withSocial); the landing sets "/" in app/(marketing)/page.tsx.
  */
  /*
    THE SHARED-LINK PREVIEW (owner, 2026-10-07: "the Frenzsave link should
    change to: download, earn credits to cash, chat and meet up, make AI videos
    and download wallpapers for free — a different description from the old one,
    from when the platform was very different"). This is what WhatsApp, X,
    Telegram and iMessage show for a Frenzsave link — including every member's
    invite link, which lands here. The search-result title/description above are
    left as they are (a ranking decision, not a preview one).
  */
  openGraph: {
    type: "website",
    siteName: "Frenzsave",
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
  },
  robots: { index: true, follow: true },
  // Home-screen install identity (iOS). With app/manifest.ts + app/apple-icon.png
  // this is what makes "Add to Home Screen" produce a real standalone app — the
  // prerequisite for Web Push on iPhone/iPad (Safari 16.4+).
  //
  // statusBarStyle "black-translucent": the app draws edge-to-edge UNDER the
  // status bar (TikTok-style) and each top chrome pads itself clear of the clock/
  // battery. The REAL fix for "content pushes too much to the top on every page
  // in the webapp" (owner, 2026-07-21, reported twice) was NOT this style — I
  // briefly tried "default" and it didn't help — it's that current iOS reports
  // `env(safe-area-inset-top)` as 0 in an installed standalone PWA, so every
  // `pt-[env(safe-area-inset-top)]` collapsed to nothing. That inset is now routed
  // through the `--frenz-safe-top` variable (globals.css), which floors it at 44px
  // in standalone mode so content always clears the bar even when iOS reports 0.
  // Staying on black-translucent (what the installed app already runs — the
  // status-bar style is cached at INSTALL time) means this CSS-only fix lands with
  // NO reinstall; CSS is re-read on every launch.
  appleWebApp: { capable: true, title: "Frenz", statusBarStyle: "black-translucent" },
  // iOS auto-links number-shaped text (phone numbers, dates, addresses,
  // emails) into tap-to-call/tap-to-mail chips — undesirable inside feed/
  // profile/comment text that isn't actually contact info.
  formatDetection: { telephone: false, date: false, address: false, email: false },
  other: {
    // Chromium's non-Apple-prefixed equivalent of `appleWebApp.capable` above.
    "mobile-web-app-capable": "yes",
    /*
      🔴 THE iOS LAUNCH IMAGE NEEDS THIS EXACT TAG (owner, 2026-10-31: "the pwa white shows before any logo appears").
      Next 15 renders `appleWebApp.capable` as `mobile-web-app-capable` only — the page had no
      `apple-mobile-web-app-capable` at all (checked on production). Without it iOS ignores every
      apple-touch-startup-image below and draws a plain WHITE launch screen before the app's own loader — the
      owner's phone (1290x2796) has its image, it was simply never used. iOS stores the launch image when the app
      is ADDED to the Home Screen, so an installed app picks this up after it is removed and added again.
    */
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  /*
    <meta name="color-scheme" content="light dark"> (2026-10-29: "it should never show white screen"). The browser reads
    it before any stylesheet, so the blank canvas shown while the CSS downloads follows the device's light/dark setting
    instead of always being white. Once the CSS is in, globals.css sets color-scheme per theme (:root light, .dark dark),
    so nothing after first paint changes.
  */
  colorScheme: "light dark",
  /*
    🔴 ZOOM IS ALLOWED AGAIN (owner, 2026-08-10: accessibility is "the crucial
    part"; Lighthouse a11y sat at 82).

    This was `maximumScale: 1, userScalable: false`, to stop iOS auto-zooming
    when an input is focused. It worked, and it did so by taking pinch-zoom away
    from everybody on every page — including the admin.

    That is a WCAG 2.1 SC 1.4.4 (Resize Text) failure and Lighthouse audits it
    by name. It is also the single most user-hostile accessibility default a
    site can ship: someone who needs to magnify a paragraph to read it cannot,
    and there is no setting anywhere that gives it back. Our own Accessibility
    Center (Part 22) offers a text-size control while this line was quietly
    overriding the platform's own.

    The auto-zoom it was preventing has a correct fix, and it is a font size,
    not a lock: iOS zooms only when a focused field's text is under 16px. That
    is now handled in globals.css for coarse pointers, which solves the actual
    problem without confiscating the gesture.
  */
  // viewportFit "cover" — content draws edge-to-edge (owner: "everything else can
  // go totally up except buttons, icons and logos"; reels/media stay full-bleed).
  // The chrome that must NOT go under the status bar (topbar, buttons, icons,
  // logos, reel controls) pads itself by var(--frenz-safe-top). Because current
  // iOS reports env(safe-area-inset-top) as 0 in a standalone PWA — and
  // @media (display-mode: standalone) proved unreliable there too — that variable
  // is floored to 44px via a JS-set `html.pwa-standalone` class (the inline script
  // in <head> below + globals.css), which reads `navigator.standalone`, the signal
  // iOS actually honours. So content is full-bleed and only the chrome comes down.
  viewportFit: "cover",
  // Standards-based fix for "the keyboard covers the fixed bottom nav /
  // composer" (iOS 17.4+, Chrome 108+): makes the LAYOUT viewport itself
  // shrink when the on-screen keyboard opens, so `100dvh` containers and
  // `position: fixed` elements (MobileNav, sheet footers) correctly reflow
  // above it instead of being hidden behind it. Falls back to the old
  // "resizes-visual" behavior (content pans under a fixed keyboard-covered
  // viewport) on older engines — no regression there, just no improvement.
  interactiveWidget: "resizes-content",
  // #050816 matches globals.css's actual dark --background exactly (was
  // #080b14 — a slightly different near-black that never matched anything
  // else in the app, a small but real inconsistency found while auditing
  // every dark-color source for the boot-flash investigation).
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#050816" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

// Native iOS launch-screen images ("apple-touch-startup-image") — confirmed
// absent before this fix. iOS shows its OWN splash BEFORE any of our JS/CSS
// runs (including the theme-aware BootSplash), auto-generating a plain WHITE
// one when no custom image is provided — so a dark-theme user saw a white
// flash on literally every launch of the installed app, no in-page fix could
// ever prevent it. Curated to the highest-population active iPhone sizes
// (not exhaustive — iPad + older/rarer models fall back to iOS's default
// plain splash, an honest, documented scoping choice). `media` must match
// each device's CSS device-width/height + pixel ratio exactly for iOS to
// pick the right file; images generated via scratchpad's gen-splash.mjs
// (solid brand background + the existing frenz-logo.png centered).
/*
  🔴 This list is DUPLICATED in public/launch.html, and that file is the one
  that matters most (2026-08-23).

  iOS reads `apple-touch-startup-image` from the LAUNCH DOCUMENT and nowhere
  else. `start_url` is `/launch.html` — a hand-written static file that inherits
  nothing from this layout — so for a while these tags existed here, on every
  page except the only page iOS actually consults at launch. The installed app
  therefore fell back to iOS's auto-generated plain-WHITE splash on every cold
  start (owner: "it still shows white on cold load entry in the pwa").

  Keep the two lists in step. If a size is added here it must be added there,
  or that device silently goes back to the white default.
*/
/*
  🔴 A REDRAWN LAUNCH IMAGE NEEDS A NEW ADDRESS (owner, 2026-11-01: still "the brand loader … before the wordmark").
  /splash/* is cached for 7 days (+30 stale) under the same URL, so phones kept the old image with the empty loader
  track: old image (track) → launch.html's first 0.6 s (no track) → the loader. Bump this, and the matching ?v= in
  public/launch.html, whenever scripts/gen-splash.mjs redraws the images.
*/
const SPLASH_IMAGE_VERSION = "20261105";
const SPLASH_SCREENS: { file: string; width: number; height: number; ratio: number }[] = [
  { file: "1170x2532", width: 390, height: 844, ratio: 3 }, // iPhone 12/13/14
  { file: "1179x2556", width: 393, height: 852, ratio: 3 }, // iPhone 14 Pro/15/16
  { file: "1206x2622", width: 402, height: 874, ratio: 3 }, // iPhone 16 Pro
  { file: "1284x2778", width: 428, height: 926, ratio: 3 }, // Pro Max / Plus
  { file: "1290x2796", width: 430, height: 932, ratio: 3 }, // Pro Max (newest)
  { file: "1320x2868", width: 440, height: 956, ratio: 3 }, // iPhone 16 Pro Max
  { file: "1125x2436", width: 375, height: 812, ratio: 3 }, // X/XS/11 Pro/12 mini/13 mini
  { file: "750x1334", width: 375, height: 667, ratio: 2 }, // SE
];

/*
  🔴 Sitewide Organization + WebSite added, and this whole block routed through
  the shared `jsonLd()` XSS-safe serializer (2026-08-16 SEO audit).

  Before this, `Organization`/`WebSite` only ever appeared NESTED as a
  `publisher`/`provider`/`isPartOf` fragment on individual content types
  (blog posts, help articles, topic pages) — there was no single top-level
  entity search engines could resolve the brand itself to, and no
  `SearchAction`, which is what makes a sitelinks search box eligible.

  Every field below is real and checkable: `logo` points at an actual file in
  `public/`, `url` is the real canonical origin. No `sameAs` — this project
  does not fabricate data it cannot verify (see lib/seo/wallpapers.ts's "no
  invented star rating" note, same principle), and no live, confirmed social
  profile URLs were found in this codebase to link. Add it only once one
  genuinely exists.

  This was also previously serialized with a raw `JSON.stringify`, not the
  `jsonLd()` helper every other structured-data block in the app uses
  (`docs/SECURITY.md`'s documented sitewide rule) — harmless while every field
  here is a static literal, but the kind of inconsistency that becomes a real
  gap the next time this block is extended with anything dynamic.
*/
const organizationLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "@id": `${siteUrl}/#organization`,
  name: "FrenzSave",
  url: siteUrl,
  logo: `${siteUrl}/icon-512.png`,
  // the founder and CEO (owner, 2026-12-12 — config/about.ts FOUNDER, in the owner's own words)
  founder: {
    "@type": "Person",
    "@id": `${siteUrl}/about#founder`,
    name: FOUNDER.name,
    alternateName: [...FOUNDER.alternateName],
    jobTitle: FOUNDER.jobTitle,
    nationality: { "@type": "Country", name: FOUNDER.nationality },
    homeLocation: { "@type": "Place", name: FOUNDER.homeLocation },
    url: `${siteUrl}/about`,
    worksFor: { "@id": `${siteUrl}/#organization` },
    ...(FOUNDER.sameAs.length ? { sameAs: [...FOUNDER.sameAs] } : {}),
  },
};

const websiteLd = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  "@id": `${siteUrl}/#website`,
  name: "FrenzSave",
  url: siteUrl,
  publisher: { "@id": `${siteUrl}/#organization` },
  /*
    No `potentialAction`/`SearchAction`. The wallpaper search box (the only
    search on the site) is client-state, not a `?q=` URL a bot could actually
    drive — declaring a SearchAction against a URL that doesn't honor it
    would be exactly the misleading-schema problem this audit is fixing
    elsewhere. Add this back if/when a query param genuinely drives a search.
  */
};

const webApplicationLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "FrenzSave",
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Web",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  description:
    "Save public videos from TikTok, Instagram, LinkedIn and more in original quality — to back up your own posts or watch offline.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    /*
      lang/dir come from the locale registry, not from two literals.

      They were hardcoded `en`/`ltr`, which is correct today and silently wrong
      the moment Arabic ships: `dir` drives the browser's own bidi algorithm, so
      a stale `ltr` mis-renders every RTL page no matter how good the translation
      is. Deriving both from one place means the first RTL locale flips the
      document without anyone remembering this file exists.

      Still a build-time constant — `DEFAULT_LOCALE` is resolved statically, so
      this does not read request state and cannot un-static the marketing routes.
    */
    <html
      lang={getLocale(DEFAULT_LOCALE)?.bcp47 ?? "en"}
      dir={isRtl(DEFAULT_LOCALE) ? "rtl" : "ltr"}
      suppressHydrationWarning
    >
      <head>
        {/* Standalone (installed-PWA) detection, set BEFORE first paint so the
            top-inset variable (--frenz-safe-top, globals.css) is already floored
            when the chrome lays out — no reflow. Driven by `navigator.standalone`
            (the signal iOS actually honours) because @media (display-mode:
            standalone) proved unreliable in the installed app, which is why the
            buttons kept jamming under the status bar. Deliberately NOT applied to
            the plain iOS browser — env() is already correct (adaptive) there, and
            flooring it fattened the landing header. */}
        {/*
          🔴 `.ios` IS SET SEPARATELY, AND THE ANDROID APK IS WHY (owner,
          2026-10-04: "on Android apk pwa it doesn't go to the safe area").

          The 44px floor below `.pwa-standalone` is an **iOS workaround**: iOS
          reports `env(safe-area-inset-top)` as 0 in an installed PWA even when
          there is a notch, so the real inset has to be guessed. Android does
          not have that bug — but an Android TWA DOES match
          `(display-mode: standalone)`, so it was picking up `.pwa-standalone`
          and therefore the 44px guess as well, on a platform whose `env()` is
          already truthful. That is a phantom band on every Android screen and
          an inset that disagrees with the device.

          So the floor is scoped to `.pwa-standalone.ios` and Android keeps the
          raw `env()`. The platform test covers iPadOS 13+, which reports a Mac
          platform string and is distinguishable only by touch points.
        */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var d=document.documentElement;var s=window.matchMedia&&window.matchMedia('(display-mode: standalone)').matches;if(s||navigator.standalone===true){d.classList.add('pwa-standalone')}var p=navigator.platform||'';if(/iPad|iPhone|iPod/.test(p)||(navigator.maxTouchPoints>1&&/Mac/.test(p))){d.classList.add('ios')}}catch(e){}})();`,
          }}
        />
        {/* Theme class MUST be set from <head>, before any first paint — a
            <body> placement leaves a paint window on streamed responses
            where the empty body flashes the default light background for
            dark users (see boot-splash.tsx's THEME_JS comment). */}
        <ThemeBootScript />
        {/* Which 3D hero this visit opens with (owner, 2026-11-28: the brick wall and the robot take turns, and a visitor
            who saw one opens with the other next time) — read before the first paint, so the words and the ground are
            already the right ones and nothing moves when the scene arrives. features/downloads/hero-rotation.ts */}
        <script dangerouslySetInnerHTML={{ __html: HERO_BOOT_JS }} />
        {/* The page's audio MIXES with the phone's music until something on it actually makes sound (owner, 2026-12-10) —
            set before any video can start. lib/media/audio-session.ts */}
        <script dangerouslySetInnerHTML={{ __html: AUDIO_SESSION_BOOT_JS }} />
        {/* Language + text DIRECTION, same reasoning as the theme above: the
            landing is statically prerendered so the server cannot know the
            locale, and Arabic rendered inside an LTR document is worse than
            English. Setting it here makes the first paint correct instead of
            reflowing the whole page after hydration. */}
        <LocaleBootScript />
        {/* Accessibility preferences — text scale, contrast, motion, targets.
            In <head> for the same reason as the two above: someone who set 150%
            text because they cannot read the default must not be shown the
            default first and a reflow second. Runs offline, needs no bundle. */}
        <A11yBootScript />
        {/* The DEAD FIRST TAP, app-wide (owner: "some buttons occasionally feel
            delayed or require two presses" … "it happens to all pages, also in
            signed in pages"). A button paints ~3s before React attaches its
            handler on a throttled phone, and taps in that window are simply
            lost. This remembers such a tap and replays it the moment that
            button hydrates. In <head> for the plainest possible reason: the
            listener has to exist before the button it is protecting is parsed.
            It reads only — never preventDefault, never stopPropagation — and it
            considers <button> and nothing else, so navigation and prefetch are
            untouched. See pending-tap.tsx for why this, and not "hydrate
            faster": −243 kB of first-load JS moved the number by 2ms. */}
        <PendingTapScript />
        {/* Boot-splash STYLE + dismissal DECISION — also in <head>, before
            first paint, so a streamed force-dynamic page (e.g. /messages)
            can't paint the F splash and then leave it up for seconds waiting
            on the hide-script in a later body chunk. See BootHead's comment. */}
        <BootHead />
        {/* app/apple-icon.png (180x180) already auto-emits the primary
            apple-touch-icon link via Next's file convention — modern iOS
            scales that single image fine. These two are legacy-size
            fallbacks (older iPad/iPhone guidance) generated alongside it by
            scripts/gen-icons.mjs; harmless to include, not load-bearing. */}
        <link rel="apple-touch-icon" sizes="152x152" href="/apple-icon-152.png" />
        <link rel="apple-touch-icon" sizes="167x167" href="/apple-icon-167.png" />
        {/* BootSplash (below) renders this as a raw <img> before React/next-image
            ever runs — preload it so the boot logo paints immediately on every
            cold load instead of waiting on a cache-cold fetch. */}
        {/* 🔴 Installed app only (2026-10-09 landing speed test): the splash never shows in a browser tab, so a
            browser tab must not spend its first, most contended moments on this image at HIGH priority. */}
        <link rel="preload" as="image" href="/brand/wordmark.png" fetchPriority="high" media="(display-mode: standalone)" />
        {SPLASH_SCREENS.flatMap(({ file, width, height, ratio }) =>
          (["light", "dark"] as const).map((theme) => (
            <link
              key={`${theme}-${file}`}
              rel="apple-touch-startup-image"
              href={`/splash/${theme}-${file}.png?v=${SPLASH_IMAGE_VERSION}`}
              media={`(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait) and (prefers-color-scheme: ${theme})`}
            />
          )),
        )}
        {/*
          ═══════════════════════════════════════════════════════════════════
           🔴 THE ADSENSE LOADER IS NOT HERE ANY MORE. IT MOVED TO
              `app/(marketing)/layout.tsx`, ON PURPOSE.
          ═══════════════════════════════════════════════════════════════════

          It used to sit in this <head>, which put it on EVERY route in the
          product — and Auto ads place themselves from the loader alone, so
          "we never mounted an ad component there" was never the question.
          That meant Google's inventory could serve on `/login`, `/admin`, all
          27 `/account` settings screens, `/studio`, `/messages`, `/create/*`
          and the download screens: pages with no publisher content, which is
          one of the clearest things an AdSense reviewer looks for.

          The marketing layout is exactly the publisher-content surface — the
          landing page, the platform downloader pages and their articles, blog,
          learn, academy, help, glossary, topics, trust and the legal pages.
          Putting the loader there scopes Google to those routes and nothing
          else.

          ── Why not gate it here on the pathname ───────────────────────────
          Because reading `headers()` in the ROOT layout makes the whole tree
          dynamic, and `/` is a static page whose LCP budget is the owner's #1
          rule. A route-group boundary costs nothing at runtime and cannot be
          got wrong by a later edit the way a conditional can.

          Verification still works: Google's crawler reads the landing page and
          every content page, all of which are inside that layout.

          `lib/monetization/ad-policy.ts` is the readable, tested statement of
          which pages are which.
        */}
        {/* Ownership verification for any network that offers a meta-tag method —
            which is the method this site supports, because the FILE method
            collides with the PWA service worker at /sw.js. */}
        <VerificationTags />
        {/* GA4 / Google Ads / Tag Manager, from an admin-set ID. */}
        <GoogleTag />
      </head>
      <body className={`${displaySans.variable} ${brandDisplay.variable} ${frenzHeading.variable} ${frenzBody.variable} ${frenzDisplay.variable} font-sans`}>
        {/* Monetag (site-wide) — the owner's network alongside AdSense. The admin
            snippets are parsed server-side into safe tags, then injected on the
            client ONLY for visitors who should see ads, so Pro/Business stay
            ad-free without un-static-ing the marketing pages. Lives in <body>
            because it renders no server markup — it injects into <head> itself. */}
        <MonetagScript />
        {/* Branded boot loader baked into the first HTML so cold entries never
            flash an empty page; it fades itself out once the document is ready. */}
        <BootSplash />
        {/* Colour-blindness filter matrices — `filter: url(#…)` can only
            reference a filter present in the document. Hidden, zero-size, and
            costs no JavaScript. */}
        <A11yColorFilters />
        {/* One-time cleanup (runs before the next-themes bootstrap): an earlier
            build force-migrated visitors to "dark". Owner decision: the default
            is SYSTEM; users pick light/dark themselves. Undo that forced value
            once (flag-guarded so explicit choices made afterwards stick). */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(!localStorage.getItem("frenz:theme-reset")){if(localStorage.getItem("theme")==="dark")localStorage.removeItem("theme");localStorage.setItem("frenz:theme-reset","1")}}catch(e){}`,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLd([organizationLd, websiteLd, webApplicationLd]),
          }}
        />
        {/* Owner decision, REVERTED 2026-08-16: SYSTEM is the default for a
            brand-new visitor again (was "light" since 2026-07-16 — see the
            full explanation on `readInitial` in lib/theme/theme-mode-client.ts
            for why that interim change is safe to undo now). `enableSystem`
            was already on either way. This is one of THREE layers that must
            agree or the theme flashes on boot — see that same note for the
            other two. */}
        <ThemeProvider
          attribute="class"
          // light by default (owner, 2026-10-31) — the same as theme-mode-client readInitial and boot-splash THEME_JS mode()
          defaultTheme="light"
          enableSystem
          disableTransitionOnChange
        >
          <ThemeCacheSync />
          {/*
            MotionConfig lives in the (app) layout, NOT here.

            Importing it at the ROOT put framer-motion — 39 kB gzipped — into
            every page's first load, including the landing, whose whole budget
            is 305 kB and which uses no framer animation at all. The marketing
            tree is CSS-animated throughout (see `.frenz-cta`, the nav lift and
            the theme pill), so it was paying for a library it never called.

            The app tree still gets the identical accessibility baseline —
            every framer transition there collapses under "reduce motion" with
            no per-component opt-in — because that is where the provider now
            sits, wrapping every route that actually animates with it.
          */}
            {/* Owner ask (2026-07-15): remove the purple/blue ambient wash
                everywhere — messages, profile, friends, home, every page —
                in favor of a flat, pure background. This decoration was the
                recurring source of the "light purple background bleed"
                reports on individual pages (patched piecemeal there before);
                removing it at the ROOT means every page gets a genuinely
                flat bg-background with nothing to bleed through, instead of
                each page needing its own opaque cover for this one shared
                decoration. Kept as a plain filled div (not deleted outright)
                so nothing behind app content is ever transparent. */}
            <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-background" />
            {children}
            {/*
              The docked bottom banner. Mounted HERE, above both route groups,
              so a navigation between them cannot unmount it and destroy the
              creative — see features/monetization/app-bottom-ad.tsx.
            */}
            <AppBottomAd />
            {/*
              ⌘K, the service worker, error capture, web vitals and the
              analytics tracker — all mounted one paint LATER (see
              DeferredShell). They were hydrating inside the first task on every
              page, and this landing's LCP is gated on that task finishing.
            */}
            <DeferredShell />
            {/* <AssistantWidget /> temporarily removed — re-add later */}
            {/* Ads are intentionally NOT global anymore — they live only on the
                marketing landing page. The app/social surfaces (home, feed,
                profiles, messages, …) are ad-free; social monetization comes later. */}
        </ThemeProvider>
      </body>
    </html>
  );
}
