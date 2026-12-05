import type { Metadata, Viewport } from "next";
import { Suspense } from "react";

import Link from "next/link";

import { DeferredSection } from "@/components/landing/deferred-section";
import { getDownloadGuide, HOMEPAGE_GUIDE_SLUGS } from "@/lib/seo/download-guides";
import { FaqJsonLd } from "@/components/landing/faq";
import { Hero } from "@/components/landing/hero";
import { HeroFx } from "@/features/downloads/hero-fx";
import { HeroVideoBoot } from "@/features/hero-video/hero-video-boot";
import { HeroVideoShow } from "@/features/hero-video/hero-video-show";
import { getHeroVideos, publicHeroVideos, withPlaceholder } from "@/lib/hero-video/server";
import { PromoteSection } from "@/components/landing/ecosystem";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { RecommendedTools } from "@/components/monetization/recommended-tools";
import { getPublicAdSummary } from "@/lib/ads-platform/public-summary";
import { productJsonLd } from "@/lib/content/genome/queries";
import { jsonLd } from "@/lib/seo/json-ld";
import { withSocial } from "@/lib/seo/page-metadata";
import { HOME_SEARCH_TITLE, SHARE_DESCRIPTION, SHARE_TITLE } from "@/lib/seo/share";
import { SITE_URL } from "@/lib/site";
import { AppBand, CreatorBand } from "@/components/landing/creator-app-bands";
import { AdSurface } from "@/features/monetization/ad-surface";
import { LazyAdSurface } from "@/features/monetization/lazy-ad-surface";
import { CriticalStyles } from "@/features/perf/critical-styles";
import { LateStylesheet } from "@/features/perf/late-stylesheet";
import { CRITICAL_CSS as LANDING_CSS } from "@/lib/perf/critical/landing";

/**
 * The marketing landing page — the first page a new visitor ever loads, and the
 * one the 2-second budget matters most on (docs/FEATURE_21_LANDING.md §4).
 *
 * This page is deliberately STATIC. It touches no dynamic API: no `cookies()`,
 * no `searchParams`, no per-visitor data. Either one would opt the whole route
 * out of static generation and make every cold visitor wait on an origin render
 * in cdg1 (Paris) — from an Africa-primary audience — instead of hitting a CDN.
 *
 * Two things used to force that, and both moved rather than disappeared:
 *  - the signed-in → /home redirect now runs in middleware.ts, at the edge;
 *  - the Share Target hand-off is read on the client by HeroLinkDownloader
 *    (folded in 2026-08-16 when the second, duplicate paste tool that used to
 *    own this was removed — see the comment there).
 *
 * The auth-dependent chrome never needed the server: SiteHeader is a client
 * component resolving the user via useUser(). Keep it that way — adding a
 * server auth read here silently un-statics the page again.
 *
 * The Suspense'd sections below are data-backed and stream in behind the hero,
 * so the shell paints immediately rather than blocking the first byte on their
 * DB queries.
 */
/*
 * DECLARED static, not merely expected to be.
 *
 * This local build has always produced `○ /`. Vercel's build produces `ƒ /` —
 * confirmed in its build log — and a dynamically-rendered route is served
 * `Cache-Control: private, no-cache, no-store` with `x-vercel-cache: MISS`,
 * which is why `/` was the ONLY prerendered route not served from the CDN
 * (`/about`, `/learn` and every downloader page come back `PRERENDER`). That
 * cost a TTFB of 799-4752ms on the page the 2-second budget exists for.
 *
 * The divergence is not a missing env var — a local build with `.env.local`
 * removed entirely still yields `○`. Rather than keep guessing at what differs
 * inside Vercel's builder, this states the intent the file has always
 * documented: the page reads no cookies, no headers and no searchParams, so
 * there is nothing for dynamic rendering to do.
 *
 * If some descendant ever DOES reach for request data, `force-static` makes
 * that visible instead of silently un-caching the front door — which is the
 * failure mode we just spent a long time diagnosing.
 *
 * Still not frozen: ISR regenerates this document so Trending stays current
 * without any visitor waiting on a DB read. The cadence comes from
 * the root layout — Next uses the LOWEST revalidate in the segment tree, so
 * a larger value declared here would be silently ignored. Change it there,
 * not here.
 *
 * ⚠️ This sentence used to name the number ("= 60"), and the number moved
 * to 86400 without it. Naming a value that lives in another file is how a
 * comment becomes a lie — and `lib/perf/vercel-cost.test.ts` read this very
 * line as a 60-second treadmill on its first run. The layout owns the value;
 * this file points at it.
 */
export const dynamic = "force-static";

/**
 * The landing's own canonical and share URL — "/" — set here and nowhere else (2026-10-29): the root layout used to
 * carry them, so every page without its own override pointed at the homepage. Static data: no request read.
 */
/**
 * The browser's own status-bar strip in the top wash's first colour, so the wash reaches the safe area in a browser tab
 * too (owner, 2026-11-27: "the gradient top section doesn't go to the safe area on browser"). Safari and Chrome colour
 * that strip from theme-color, which the page cannot paint. Only themeColor — the root layout's other viewport fields stay.
 */
/*
  🔴 BLACK OVER THE HERO VIDEOS (owner, 2026-12-04: "the browser safe area theme is still not black but dark purple").
  The browser takes its status-bar strip from the theme-color in the page's own HTML — repainting it from a script came too
  late — so the page writes BLACK there when the hero videos are on (read when the page is generated, like the hero), and
  the wave's night sky when they are off.
*/
export async function generateViewport(): Promise<Viewport> {
  const videos = publicHeroVideos(await getHeroVideos()).length > 0;
  // the wave hero's night sky (2026-11-29) — the robot's turn repaints it (features/downloads/hero-rotation.ts)
  const colour = videos ? "#000000" : "#140a38";
  return {
    themeColor: [
      { media: "(prefers-color-scheme: dark)", color: colour },
      { media: "(prefers-color-scheme: light)", color: colour },
    ],
  };
}

export const metadata: Metadata = withSocial({
  title: { absolute: HOME_SEARCH_TITLE },
  description: SHARE_DESCRIPTION,
  alternates: { canonical: "/" },
  // link previews keep the full owner title (2026-10-07); only the search title is shortened
  openGraph: { title: SHARE_TITLE },
  twitter: { title: SHARE_TITLE },
});

/**
 * One section break's ad slot.
 *
 * A local alias rather than eight repetitions of the same three props — the
 * container width and spacing are a property of this page's rhythm, so they
 * belong in one place where changing them changes every break at once.
 */
function SectionAd() {
  return (
    <div className="container max-w-5xl px-3 py-2">
      <LazyAdSurface zone="landing_section_break" fullBleed wideSelfAd />
    </div>
  );
}

export default async function HomePage() {
  // read at the page's (re)generation — never per visitor (brief §27, §35)
  // the hero videos' read starts first and runs beside the ad summary (both cached; read when the page is generated)
  const heroVideosRead = getHeroVideos();
  const ads = await getPublicAdSummary();
  const heroVideos = await heroVideosRead;
  // the two hero videos (Admin → Landing → Hero videos) — none: the wave / robot hero exactly as before
  const videoSlides = await withPlaceholder(publicHeroVideos(heroVideos));
  const videos = videoSlides.length > 0;
  // the videos fill the hero layer behind the header and the words (owner's design, 2026-12-04)
  const heroVideo = videos ? <HeroVideoShow slides={videoSlides} fill /> : undefined;
  return (
    <>
      {/* first paint from CSS in this HTML; the full sheet after hydration (lib/perf/critical-css.ts) */}
      <CriticalStyles name="landing" css={LANDING_CSS} />
      <LateStylesheet sheet="entry" />
      {/*
        Instant return (2026-11-01, public/sw/strategies.js instantDocument): the service worker may answer `/` from its
        copy without asking the server, so the middleware rule "a signed-in member's / goes to /downloads" is applied
        here too — before anything else runs. Same exceptions as the middleware: a shared ?url= / ?text= stays, and so
        does ?guest= (/downloads sends a member here when Supabase can't be reached — app/(app)/downloads/page.tsx).
        Supabase's session cookies are readable by the page (lib/supabase/cookie-options.ts).
      */}
      <script
        dangerouslySetInnerHTML={{
          __html: `try{if(document.cookie.indexOf("-auth-token")>-1&&!/[?&](url|text|guest)=/.test(location.search))location.replace("/downloads")}catch(e){}`,
        }}
      />
      {/*
        Product entities, emitted from the Product Genome so the machine-readable
        description and the human-readable copy cannot drift — they are one record.
        Only CLAIMABLE products appear: `productJsonLd` filters on veracity, so an
        unbuilt product can never be published as a schema.org entity. Emitted here
        on the ecosystem pillar page rather than in the root layout, which would
        ship these bytes on every signed-in app page for no benefit.
      */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd({ "@context": "https://schema.org", "@graph": productJsonLd(SITE_URL) }),
        }}
      />
      {/*
        The landing page follows the VISITOR'S THEME — it is not pinned to dark.
        `public/main landing page.jpg` is the dark-theme design; the light theme
        gets its own treatment of the same composition (same layout, same effects,
        light ground and softened glows) rather than a forced dark page.

        Every landing section below styles both, so this wrapper only carries the
        theme tokens. Deliberately no `dark` class and no transform here: forcing
        the class would override the site toggle, and a transform would make this a
        containing block and break the `position: fixed` header, its portalled
        mobile menu, and the sticky ad (the failure removed in 135ed36).
      */}
      {/*
        🔴 REVERSED 2026-08-17 (owner: "change the landing page body theme from
        grey to white like the download page" → "the body, header, everything
        thats gray background to white"). The 2026-08-16 entry directly below
        is the decision this replaces — kept deliberately, in two passes, one
        day earlier. Left in place rather than deleted as a record that gray
        was tried on purpose, in case a future request asks for it back. The
        header's `topGradient` wash stays removed either way — that was never
        about the gray ground, and the owner was explicit it's /downloads-only.
      */}
      {/* the profile cover wash from the very top — safe area, header and hero as one (owner, 2026-11-27) */}
      {/* relative + isolate: the alive hero (owner, 2026-11-28) sits behind the header and hero, inside this box */}
      {/* with the videos: the wave's layout and strip colour before anything paints (features/hero-video/hero-video-boot.tsx) */}
      {videos ? <HeroVideoBoot /> : null}
      <div className="fz-cover-top relative isolate bg-background text-foreground">
        <HeroFx video={heroVideo} />
        <SiteHeader landing cover />
        <main>
        <Hero />
        {/*
          Everything below the hero is skipped for layout and paint until it is
          scrolled near.

          MEASURED cause, not a guess: FCP on `/` lands around 1.1s while the
          hero H1 — the LCP element — paints at ~2.5s. Blocking webfonts barely
          moved it (2504ms vs 2588ms), so the gap is not the font; it is the
          main thread doing style and layout for a ten-section document (heavy
          hero effects, a full phone mockup) on a 4x-throttled CPU before it can
          paint the top of the page.

          `content-visibility: auto` lets the browser skip that work for
          offscreen subtrees entirely. `contain-intrinsic-size` supplies a
          placeholder height so the scrollbar and anchor links stay honest —
          without it the page would collapse and jump as sections realise their
          real size. Pure CSS: no JS, no visual change, and it degrades to
          today's behaviour on browsers that do not support it.
        */}
        {/*
          🔴 ONE wrapper with a 900px guess is a layout-shift machine (owner,
          2026-08-10: CLS measured at 0.684, up from 0.009).

          `content-visibility: auto` was applied to a SINGLE div wrapping every
          section below the hero — the mockup, the creators grid, the showcase,
          the tools, the CTA, the SEO links and the FAQ. `contain-intrinsic-size`
          told the browser that whole subtree was 900px tall. It is several
          thousand.

          So the document reported one height, and the moment the wrapper came
          near the viewport it rendered and grew by thousands of pixels. That is
          not a small correction, it is the page changing length underneath a
          scrolling finger, and CLS scores exactly that.

          The technique is right and is still used on the history page — but
          there it wraps ONE day section at a time, with `auto` remembering each
          real height after the first pass. Applied to ten heterogeneous
          sections at once, a single placeholder cannot be right for any of them.

          The wrapper is removed rather than re-tuned. Its stated purpose was to
          skip layout for the phone mockup, which no longer exists, so the cost
          it was compensating for is gone with it.
        */}
        <div>
        {/*
          🔴 The Downloads phone mockup is REMOVED (owner, 2026-08-10, with a
          screenshot of the section).

          It was the single most expensive thing below the hero: a full phone
          frame with its own shadow stack, a rendered Downloads screen inside
          it, and six feature cards — all of it decoration, none of it something
          a visitor can use. The comment above this block already named it as
          the reason the LCP element waited on style and layout for a ten-section
          document.

          Removing it takes the markup, its images and its share of the
          main-thread work out of the page entirely, which is worth more than
          the `content-visibility` wrapper that was compensating for it.
        */}

        {/*
          🔴 REMOVED 2026-08-23 — the "Premium Experience" panel and its 2×2
          image grid (owner: "remove premium experience section in the landing
          page and this four image grid section since the wallpaper page is the
          main image download page, so it improves the landing CLS, FCP and
          LCP").

          It was also, measurably, the landing's LCP element: a cold-start audit
          the same day (slow-4G + 4x CPU) found the first LCP candidate was the
          hero paragraph at 932ms, and LCP then REGRESSED to 1872ms waiting on
          the first tile of this grid — four `next/image` requests, a client
          island for the viewer, and a `min-h-[560px]` Suspense hole above the
          fold. Removing it deletes that regression outright rather than tuning
          it, and hands image browsing to /wallpapers, which is the surface
          built for it.

          `CreatorsSection` and `FeedGridGallery` are deleted with it, along
          with the admin Landing panel's feed-grid slot that fed them — an
          admin control whose output renders nowhere is exactly the dead
          affordance this codebase keeps having to remove.
        */}

        {/*
          🔴 REMOVED 2026-08-23 — the four-up stats band (owner).

          "12 Platforms supported" was real (derived from the registry), but it
          sat beside "4 Watermark-free sources" and "17 Features shipped" —
          numbers a visitor cannot check and that read as invented, which is
          exactly the pattern flagged in the standing no-fabricated-stats rule.
          A counter nobody can verify costs more trust than it buys, and the
          platform count is already stated honestly by PlatformShowcase below.
        */}

        {/*
          🔴 A section-break ad slot between EVERY section (owner, 2026-08-30).

          `SectionAd` is the lazy wrapper — nothing is requested until the reader
          is within about a screen of it, which is what makes eight placements
          affordable on the page with the 1.6s budget. An unfilled zone collapses
          to nothing, and the ExoClick format behind it serves nothing until the
          ExoClick switch is on, so the default landing page is byte-for-byte the
          one that was here before.

          Deliberately BETWEEN sections and never inside one: each section owns
          its own vertical rhythm and background treatment, and a unit dropped
          inside would sit on a ground it was not designed for.
        */}

        {/*
          ══ THE ECOSYSTEM, BY HIERARCHY (Landing + Download brief, owner 2026-10-08) ══
          "DOWNLOAD · CREATE · DISCOVER · PROMOTE — through hierarchy rather
          than clutter." The hero above is Download; then one row of
          shortcuts, Frenz AI as the one large panel (PRIMARY), three small
          Discover cards (SECONDARY), one quiet Promote band (BUSINESS), and
          the downloader's own story after them. See components/landing/ecosystem.tsx.

          REMOVED on the audit, not lost:
           · ProductGrid ("One Platform. Unlimited Possibilities.") — the
             Discover/AI/Promote sections say the same thing, with real doors.
             Discover keeps its #products anchor for the header link.
           · PlatformShowcase ("Save from 11 Platforms") — the THIRD listing of
             the same platforms on one page (the hero's chips and the SEO link
             list below both stay).
        */}
        {/*
          ══ BELOW THE HERO, NOTHING LOADS UNTIL IT IS SCROLLED NEAR (owner, 2026-10-19) ══
          "Make sure the landing is very light … remove duplicate in relevant things that consume
          weight, below section shouldn't load on landing."

          Each DeferredSection is an empty placeholder (its anchor id + its height measured at 390 px)
          until the visitor's first scroll brings it within a screen; then all five parts arrive in ONE static, CDN-cached
          response (app/landing-sections/route.ts, lib/landing/deferred-sections.ts). Server markup
          ships twice (HTML + RSC payload), so these sections were ~28 KB of a 64 KB gzipped document.

          REMOVED as duplicates the same day:
           · DiscoverSection (Reels · Feed · Wallpapers) — Wallpapers is a hero Tools card, Reels and
             Feed are in the bottom nav, and the footer's Products column lists all three.
           · CtaBanner ("Ready to get started?") — its one button scrolled back up to the paste box.
           · the second `homepage_top` slot — the same zone already sat above the platform links.
          Kept in the document: the Promote card (its facts are the live ad catalogue), the
          section-break ad slots, and the FAQ's structured data.
        */}
        {/*
          2026-10-28 (owner: "the landing page is terrible while the Download page is okay"): the order of
          design/frenz-landing.html — hero (download box, result card, batch, Tools), How it works, Creator Lounge,
          the app, the platform links, FAQ. The big Frenz AI band and "Powerful features" are gone (the Tools grid
          carries Frenz AI); the Promote card moved down beside the FAQ. Every ad break stays.
        */}
        <SectionAd />

        <DeferredSection part="how" id="how-it-works" minHeight={619} />

        {/* Admin-managed recommended tools (renders nothing when empty) */}
        <Suspense fallback={null}>
          <RecommendedTools
            placement="homepage"
            title="Recommended tools"
            className="container max-w-5xl px-3 py-8"
          />
        </Suspense>

        <SectionAd />

        {/* the new design's Creator Lounge and app bands (owner, 2026-10-28) */}
        <CreatorBand />
        <AppBand />

        <SectionAd />

        {/* An ad above the platform links — the section the hero's "All platforms" lands on. */}
        <div className="container max-w-5xl px-3 py-2">
          <AdSurface zone="homepage_top" maxWidth="max-w-3xl" wideSelfAd />
        </div>

        {/*
          The four most important guides, linked from the homepage in the FIRST HTML (owner's SEO brief, 2026-11-28 §6).
          Deliberately not a DeferredSection: those arrive on scroll, and a link a crawler never receives passes nothing.
          Four plain links — no images, no script, a few hundred bytes.
        */}
        <nav aria-labelledby="popular-guides" className="container max-w-5xl px-3 py-6">
          <h2 id="popular-guides" className="text-xl font-semibold tracking-[-0.02em]">
            Popular guides
          </h2>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {HOMEPAGE_GUIDE_SLUGS.map((slug) => {
              const g = getDownloadGuide(slug);
              return g ? (
                <li key={slug}>
                  <Link href={`https://download.frenzsave.com/${slug}`} className="block rounded-2xl border border-border/70 bg-card px-4 py-3 text-[15px] font-semibold text-foreground transition hover:border-primary/40">
                    {g.h1}
                  </Link>
                </li>
              ) : null;
            })}
          </ul>
          <Link href="https://download.frenzsave.com/guides" className="mt-3 inline-block text-sm font-semibold text-primary hover:underline">
            All guides
          </Link>
        </nav>

        {/* The internal links to each platform page (how those pages are discovered). */}
        <DeferredSection part="platforms" id="platforms" minHeight={918} />

        <SectionAd />

        <PromoteSection ads={ads} />

        <FaqJsonLd />
        <DeferredSection part="faq" id="faq" minHeight={768} />
        </div>
        </main>
        <SiteFooter />
      </div>
      {/*
        The bottom banner, the idle interstitial and the page-level script tag
        moved to `app/(marketing)/layout.tsx` so every page in the group carries
        them — including the ~148 generated downloader pages and the ones with
        no paste box. Rendering them here as well would mount two of each.
      */}
    </>
  );
}
