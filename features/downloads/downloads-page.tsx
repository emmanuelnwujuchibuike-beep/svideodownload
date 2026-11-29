"use client";

import { AppBand, CreatorBand } from "@/components/landing/creator-app-bands";
import type { AdDiscount } from "@/lib/ads-platform/public-summary";
import { PromoteButton } from "@/features/downloads/promote-button";
import { DownloadDisclaimer } from "@/components/legal/download-disclaimer";
import { DownloadBox } from "@/features/downloads/download-box";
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
}: {
  /** "More from Frenz Studio" — a server-rendered button + native popover (features/more-from-studio/studio-more.tsx), no client JS. */
  studio?: React.ReactNode;
  /** The live ad promotion's percentage for the "Advertise on Frenz" tag — null: no tag (lib/ads-platform/public-summary.ts). */
  adDiscount?: AdDiscount | null;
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
      <HeroFx />
      <HomeHero />
      {notice ? <div className="mt-5">{notice}</div> : null}

      {/* the paste box is plain white (owner, 2026-11-27: "why is this placeholder background still gradient instead of
          plain white") — no gradient on it or on anything inside it */}
      <Card as="section" raised id="download" aria-label="Download a link" className="mt-5 scroll-mt-20 rounded-[30px] border-transparent p-3 shadow-[0_0_0_1px_rgba(30,20,70,0.06),0_24px_50px_-20px_rgba(60,40,140,0.35)] dark:border-frenz-line dark:shadow-[0_24px_50px_-20px_rgba(0,0,0,0.7)]">
        <DownloadBox surface="frenz" platformStatus={platformStatus} multiLink={multiLink} />
      </Card>
      {/* "More from Frenz Studio" left, "Advertise on Frenz" right — one row, the same height (owner, 2026-11-29: the ad
          button moved here from the top bar; "on the ad button only write advertise on Frenz"). Both the same width — each
          half of one row, capped on a wide screen (owner, 2026-11-29: "both buttons are not same size in width"). */}
      <div className="mx-auto mt-3 grid max-w-md grid-cols-2 gap-2 has-[>div:empty]:grid-cols-1">
        {studio ? <div className="flex min-w-0 [&:empty]:hidden">{studio}</div> : null}
        <PromoteButton discount={adDiscount} />
      </div>

      {/* Frenz AI + Wallpapers, between the paste card and Batch download (owner, 2026-11-01) — static glass, no server read */}
      <ToolRows className="mt-3" />

      <MultiLinkButton config={multiLink} surface="frenz" className="mt-3" />

      <LiveDownloads />

      {/* the ad sits where the Frenz AI and Wallpapers cards were (owner, 2026-10-19); they are rows above Batch download now */}
      {/* waits for the first scroll/tap like every first-screen ad (features/monetization/first-interaction.ts) */}
      {/* the wide self-ad card, the same width as the landing's (owner, 2026-11-27: "the Download page ad … width didn't
          get bigger like the landing page") */}
      <LazyAdSurface zone="under_download" fullBleed wideSelfAd className="mt-6" />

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
