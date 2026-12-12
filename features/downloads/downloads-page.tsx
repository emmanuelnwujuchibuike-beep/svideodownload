"use client";

import { AppBand, CreatorBand } from "@/components/landing/creator-app-bands";
import { WalletCube } from "@/features/downloads/wallet-cube";
import type { AdDiscount } from "@/lib/ads-platform/public-summary";
import { PromoteButton } from "@/features/downloads/promote-button";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { PasteGlow } from "@/features/downloads/paste-glow";
import { DownloadBox } from "@/features/downloads/download-box";
import { HeroTiles } from "@/features/downloads/hero-tiles";
import { ToolRows } from "@/features/downloads/tool-rows";
import { HeroFx } from "@/features/downloads/hero-fx";
import { HomeHero, LiveDownloads, StorageRow } from "@/features/downloads/home-screen";
import { MultiLinkButton } from "@/features/downloader/multi-link/multi-link-button";
import { Card } from "@/features/frenz-ui/primitives";
import { useHistory } from "@/features/history/use-history";
import { LazyAdSurface } from "@/features/monetization/lazy-ad-surface";
import { DownloadHistoryAd } from "@/features/monetization/download-history-ad";
import { DownloadInterstitial } from "@/features/monetization/download-interstitial";
import { ExitIntent } from "@/features/monetization/exit-intent";
import { TiredOfAds } from "@/features/monetization/tired-of-ads";
import { HeroSwipeLazy, HeroVideoControlsLazy } from "@/features/hero-video/lazy";
import type { MultiLinkPublicConfig } from "@/lib/downloads/multi-link-config";
import type { PlatformStatusMap } from "@/lib/platform-status";

/**
 * /downloads — the member's Home tab, rebuilt to design/Main.dc.html (2026-10-18).
 *
 * The page the design draws, top to bottom: the hero (the existing H1 and its line, owner), the
 * paste card, the Frenz AI and Wallpapers rows, Batch download, the transfers in flight, Cloud storage
 * (Recent lives in History now, owner).
 *
 * Kept from the old page because they are revenue or legal, not layout: the three ad zones
 * (each collapses when unfilled), "Tired of ads", the download interstitial, exit intent and the
 * trademark disclaimer. Gone, for the owner's "everything must be light weight": the stat tiles,
 * quick actions, the side rail, the trust strip and the in-page wallpaper gallery (Wallpapers is
 * one tap away) — and with the gallery, the 600-row wallpaper read on every visit.
 */
export function DownloadsPage({
  platformStatus,
  multiLink,
  notice = null,
  studio = null,
  adDiscount = null,
  wallpaperTimes = [],
  downloadCount = null,
  heroVideo = null,
}: {
  /** owner 2026-12-04: the hero videos (features/hero-video) — they fill the hero layer; the words get the control pill */
  heroVideo?: React.ReactNode;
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
  platformStatus?: PlatformStatusMap;
  multiLink?: MultiLinkPublicConfig;
}) {
  const { items } = useHistory();

  return (
    // fz-cover-page: the profile cover wash behind the safe area, the app's top bar and this page's hero, as one surface
    // (owner, 2026-11-27) — globals.css body:has(.fz-cover-page), so the shell's bar is reached without a prop
    <div className="fz-cover-page frenz-ui mx-auto max-w-2xl px-1 text-frenz-ink">
      {/* the alive hero behind the bar and the hero (owner, 2026-11-28) — starts after the page opens */}
      <HeroFx video={heroVideo ?? undefined} />
      {heroVideo ? (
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

      {/* the paste box is plain white (owner, 2026-11-27: "why is this placeholder background still gradient instead of
          plain white") — no gradient on it or on anything inside it */}
      <Card as="section" raised id="download" aria-label="Download a link" className="fz-paste-stripe mt-5 scroll-mt-20 rounded-[22px] border-[rgba(139,125,255,0.2)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_14px_34px_-22px_rgba(60,40,140,0.4)] dark:border-frenz-line dark:shadow-[0_24px_50px_-20px_rgba(0,0,0,0.7)]">
        <PasteGlow />
        <DownloadBox surface="frenz" platformStatus={platformStatus} multiLink={multiLink} downloadCount={downloadCount} />
      </Card>
      {/* the hero row: Wallet, AI, Wallpapers, Advertise — cubes with one word each (owner, 2026-12-01, like the Aurum dashboard's
          quick actions). Wallet took Studio's slot and Studio's door went up to the top bar, where the wallet was (owner,
          2026-12-11); the Studio sheet itself is still rendered here, opened from the top bar. */}
      <HeroTiles className="mt-4">
        <WalletCube />
        <ToolRows wallpaperTimes={wallpaperTimes} />
        <PromoteButton discount={adDiscount} />
      </HeroTiles>
      {studio}

      <MultiLinkButton config={multiLink} surface="frenz" className="mt-3" />

      <LiveDownloads />

      {/* the ad sits where the Frenz AI and Wallpapers cards were (owner, 2026-10-19); they are rows above Batch download now */}
      {/* waits for the first scroll/tap like every first-screen ad (features/monetization/first-interaction.ts) */}
      {/* the wide self-ad card, the same width as the landing's (owner, 2026-11-27: "the Download page ad … width didn't
          get bigger like the landing page") */}
      {/* not with the hero video (owner, 2026-12-04, "First screen only": an ad video under a video hero clashes and makes the
          hero look like an ad); back as before when the videos are off — the history ads further down stay */}
      {heroVideo ? null : <LazyAdSurface zone="under_download" fullBleed wideSelfAd className="mt-6" />}

      <StorageRow items={items} />

      <DownloadHistoryAd position="top" maxWidth="max-w-3xl" wideSelfAd />
      <TiredOfAds />
      <DownloadHistoryAd position="bottom" maxWidth="max-w-3xl" wideSelfAd />

      {/* the new design's Creator Lounge and app bands (owner, 2026-10-28); the app band hides once installed */}
      <CreatorBand inPage />
      <AppBand inPage />

      <div className="mt-6">
        <DownloadDisclaimer variant="card" />
      </div>

      {/* Render nothing for premium visitors (see each) — revenue furniture, not layout. */}
      <DownloadInterstitial />
      <ExitIntent />
    </div>
  );
}
