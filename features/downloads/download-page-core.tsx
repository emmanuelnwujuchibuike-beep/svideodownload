"use client";

import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import type { AdDiscount } from "@/lib/ads-platform/public-summary";
import { PromoteButton } from "@/features/downloads/promote-button";
import { RightsNotice } from "@/components/legal/rights-notice";
import { LazyAdSurface } from "@/features/monetization/lazy-ad-surface";
import { DownloadBox } from "@/features/downloads/download-box";
import { PasteGlow } from "@/features/downloads/paste-glow";
import { HeroTiles } from "@/features/downloads/hero-tiles";
import { ToolRows } from "@/features/downloads/tool-rows";
import { HomeHero, LiveDownloads, StorageRow } from "@/features/downloads/home-screen";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { Card } from "@/features/frenz-ui/primitives";
import type { MultiLinkPublicConfig } from "@/lib/downloads/multi-link-config";
import { DownloadStats } from "@/features/downloads/downloads-sections";
import { useHistory } from "@/features/history/use-history";
import { InstallHeroBanner } from "@/features/pwa/install-button";
import type { PlatformStatusMap } from "@/lib/platform-status";
import { HeroSwipeLazy, HeroVideoControlsLazy } from "@/features/hero-video/lazy";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE SHARED TOP OF /downloads — now also the landing page's hero
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-08-16, after several rounds of hand-building a landing hero
 * that merely LOOKED like the Download page: "make the download page to the
 * reusable, i want the landing page to be like the download page exactly…
 * let the from the recent download all the way up to the download, discover
 * explore text, all section must be shared, remove the old landing section,
 * from the iphone mockup above."
 *
 * This is that extraction. `downloads-page.tsx`'s own render — hero → paste
 * card → Explore/Wallpaper tiles → ad slot → cloud storage → stat tiles →
 * recent downloads — moves here VERBATIM (same components, same order, same
 * classes) and both `/downloads` and the landing page render THIS, not two
 * copies that have to be kept in sync by hand. Everything below "Recent
 * downloads" on /downloads — quick actions, the usage dashboard, the
 * downloading/history/wallpaper-gallery grid, the trust strip — stays where
 * it is, in `downloads-page.tsx`, because the owner named "recent download"
 * as the explicit lower boundary of what's shared.
 *
 * ── Why this works for a signed-OUT landing visitor ─────────────────────────
 * Every piece here already supports the guest state — `useHistory()`,
 * `useEntitlements()` (inside `DownloadBox`/`CloudStorageCard`) all degrade to
 * anonymous/guest defaults elsewhere in this app (the whole guest-library
 * system). `RecentDownloads` and the "Downloading" list on /downloads already
 * self-hide on empty history (`if (recent.length === 0) return null`), so a
 * visitor with nothing downloaded yet simply doesn't see that section — never
 * an empty-state placeholder, never fabricated content. The `/downloads`
 * ROUTE's own sign-in redirect is a page-level product decision (that URL is
 * the full personal dashboard), not a requirement of these components.
 *
 * `disclaimer`: /downloads renders `DownloadDisclaimer` far below this block
 * (after the whole Hub grid). The landing page has no other place for it once
 * its own hand-built CTA stack — the thing that used to carry it — is gone,
 * so this component renders it too, immediately after Recent downloads,
 * keyed by `showDisclaimer` so `/downloads` doesn't end up with two copies.
 *
 * ── 2026-10-18: one layout, the redesign (design/Main.dc.html) ─────────────
 * /downloads renders its own Home screen now (downloads-page.tsx), so the landing is the only
 * caller, and it draws the same sections from features/downloads/home-screen.tsx. The old layout
 * (DownloadsHero, the Frenz AI / Wallpaper tiles, the credits strip, More to Explore, the Cloud
 * storage card) is gone from this file: nothing rendered it, and it was ~3 kB on the landing's
 * first load — the route the 2-second budget exists for. Every landing-only piece stays: the
 * install-banner choice, the rotating multi-format slot, the under-download zone, the stat tiles
 * once there are downloads, and the disclaimer. No Recent section (owner, 2026-10-18).
 */
export function DownloadPageCore({
  platformStatus,
  showDisclaimer = false,
  /** Admin "Feature visibility" for the Multi-Link batch downloader — read on
   *  the server page (this file and `DownloadBox` are both client components)
   *  and passed straight through, exactly like `platformStatus`. */
  multiLink,
  installBanner = true,
  multiFormatSlot = false,
  hideEmptyStats = false,
  /**
   * 🔴 Whether the Frenz AI and Wallpapers rows appear.
   * Default FALSE, deliberately: a caller that forgets to pass this gets no AI door rather than
   * accidentally advertising the feature. The landing passes it (owner, 2026-10-05).
   */
  showFrenzAi = false,
  showStorage = true,
  notice = null,
  studio = null,
  adDiscount = null,
  wallpaperTimes = [],
  downloadCount = null,
  videoHero = false,
}: {
  /** owner 2026-12-04: the hero videos fill the page's hero layer (app/(marketing)/page.tsx) — the words make room and get the control pill */
  videoHero?: boolean;
  /** owner 2026-12-03: the total downloads beside the platforms line (lib/downloads/public-count.ts) */
  downloadCount?: { value: number; sample: boolean } | null;
  /** "More from Frenz Studio" — a server-rendered button + native popover (features/more-from-studio/studio-more.tsx), no client JS. */
  studio?: React.ReactNode;
  /** The live ad promotion's percentage for the "Advertise on Frenz" tag — null: no tag (lib/ads-platform/public-summary.ts). */
  adDiscount?: AdDiscount | null;
  /** owner 2026-12-10: the newest wallpapers' publish times (lib/wallpapers-new.ts) — the Wallpapers cube's "+N new" */
  wallpaperTimes?: number[];
  /** The service-status warning, drawn right above the paste box (features/downloads/service-notice.tsx). */
  notice?: React.ReactNode;
  /** the Cloud storage row — off on the landing, where a guest has none (owner, 2026-10-28) */
  showStorage?: boolean;
  platformStatus?: PlatformStatusMap;
  showDisclaimer?: boolean;
  multiLink?: MultiLinkPublicConfig;
  /**
   * Whether to render the Install banner under the paste box.
   *
   * Off on the LANDING (owner, 2026-08-25: the hero's install CTA "is causing
   * visual noise") — that page carries `InstallHeaderCta` in its top bar instead.
   */
  installBanner?: boolean;
  showFrenzAi?: boolean;
  /**
   * Whether to render the multi-format slot. LANDING ONLY: one zone id cannot serve two
   * placements, so a slot that quietly follows the component onto another route is how the
   * duplicate-zone bug comes back.
   */
  multiFormatSlot?: boolean;
  /**
   * Hide the stat tiles while the visitor has no downloads (Landing brief §2, 2026-10-08): four
   * tiles reading "0" and "—" were a screen of nothing.
   */
  hideEmptyStats?: boolean;
}) {
  const { items } = useHistory();

  return (
    <div className="frenz-ui mx-auto max-w-2xl px-1 text-frenz-ink">
      {videoHero ? (
        <>
          {/* owner's design (2026-12-04): the speaker and Hide Text in one pill under the header, then the video shows
              clear down to the words, which sit on its lower part */}
          {/* the words' area is also where a finger slides the videos (they sit behind it, in the hero layer); a plain
              box — it holds the LCP heading — and the swipe attaches to it by id (features/hero-video/hero-swipe.tsx) */}
          <div id="fz-hero-swipe" className="touch-pan-y select-none">
            <div className="mt-2">
              <HeroVideoControlsLazy />
            </div>
            <div aria-hidden className="h-[clamp(4.2875rem,calc(30vw-1.7125rem),7.2875rem)]" />
            <HomeHero />
          </div>
          <HeroSwipeLazy targetId="fz-hero-swipe" />
        </>
      ) : (
        <HomeHero />
      )}
      {notice ? <div className="mt-5">{notice}</div> : null}
      {/* the paste box is plain white (owner, 2026-11-27), with an electric blue-to-lilac glow on its lower half (2026-12-11, paste-glow.tsx) */}
      <Card as="section" raised id="download" aria-label="Download a link" className="fz-paste-stripe mt-5 scroll-mt-20 rounded-[22px] border-[rgba(139,125,255,0.2)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_34px_-22px_rgba(60,40,140,0.4)] dark:border-frenz-line dark:shadow-[0_24px_50px_-20px_rgba(0,0,0,0.7)]">
        <PasteGlow />
        <DownloadBox surface="frenz" platformStatus={platformStatus} multiLink={multiLink} downloadCount={downloadCount} afterForm={installBanner ? <InstallHeroBanner /> : null} />
      </Card>
      {/* the hero row: Studio, AI, Wallpapers, Advertise — cubes with one word each (owner, 2026-12-01, like the Aurum dashboard's quick actions) */}
      <HeroTiles className="mt-4">
        {studio}
        {showFrenzAi ? <ToolRows wallpaperTimes={wallpaperTimes} /> : null}
        <PromoteButton discount={adDiscount} />
      </HeroTiles>
      <MultiLinkButton config={multiLink} surface="frenz" className="mt-3" />
      {/* the rights notice, directly under the tool (owner, 2026-10-29) — static text, nothing loaded for it */}
      <RightsNotice className="mt-3 px-2 text-frenz-muted" />
      <LiveDownloads />
      {/*
        The multi-format slot (owner, 2026-09-01: "below the explore feature and wallpaper button", above
        the storage card — and again 2026-10-19: under the Wallpaper and AI cards). `landing_under_wallpaper` is an ordinary ad
        zone, so it takes AdSense, an Adsterra iframe, a social link or a native unit; lazy and
        code-split, never requested until the reader is near it.
      */}
      {/*
        🔴 NOT WITH THE HERO VIDEO (owner, 2026-12-04: a video ad under a video hero clashes "with both audio and playback",
        is visual noise, and makes the hero look like an ad — "First screen only"). With the hero videos on, the two ads that
        share the first screen with them (this one and under_download below) are not rendered; the ads further down stay.
        With the videos off, both come back exactly as before.
      */}
      {multiFormatSlot && !videoHero ? (
        <div className="mt-6">
          {/* one unit since HilltopAds was removed (2026-12-05) — no rotation to run */}
          <LazyAdSurface zone="landing_under_wallpaper" wideSelfAd />
        </div>
      ) : null}
      {showStorage ? <StorageRow items={items} /> : null}
      {/* below Cloud storage, given room (owner, 2026-08-30); fullBleed — no white frame round the unit */}
      {/* waits for the first scroll/tap like every first-screen ad (features/monetization/first-interaction.ts) */}
      {videoHero ? null : <LazyAdSurface zone="under_download" fullBleed wideSelfAd className="mt-6" />}
      {hideEmptyStats && items.length === 0 ? null : (
        <div className="mt-3">
          <DownloadStats items={items} />
        </div>
      )}
      {showDisclaimer ? (
        <div className="mt-3">
          <DownloadDisclaimer variant="card" />
        </div>
      ) : null}
    </div>
  );
}
