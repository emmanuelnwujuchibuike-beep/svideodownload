import { DownloadPageCore } from "@/features/downloads/download-page-core";
import { getAdDiscount } from "@/lib/ads-platform/public-summary";
import { getRecentWallpaperTimes } from "@/lib/wallpapers-new";
import { ServiceNotice } from "@/features/downloads/service-notice";
import { getLandingSettings } from "@/lib/landing/settings";
import { getMultiLinkSettings, publicMultiLinkConfig } from "@/lib/downloads/multi-link";
import { getPlatformStatus } from "@/lib/platform-status-store";
import { StudioMore } from "@/features/more-from-studio/studio-more";
import { getStudioLinks, visibleStudioLinks } from "@/lib/more-from-studio/links";
import { getPublicDownloadCount } from "@/lib/downloads/public-count";
import { getHeroVideos, publicHeroVideos } from "@/lib/hero-video/server";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE LANDING HERO — now literally the Download page's own top section
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-08-16, after several rounds of a hand-built lookalike hero:
 * "make the download page to the reusable, i want the landing page to be
 * like the download page exactly, only below the recent download section in
 * download page should not be in the landing page, let the from the recent
 * download all the way up to the download, discover explore text, all
 * section must be shared, remove the old landing section, from the iphone
 * mockup above."
 *
 * Everything that used to live here — the eyebrow badge, the "Download.
 * Discover/Connect. Explore." H1 built a second time, the phone mockup, the
 * bitmoji avatar stack, the CTA-stack paste form, the "No Watermark / Full
 * HD / 100% Free / Fast" strip, the four-tile trust row — is GONE. All of it
 * was a separate implementation that had to be kept looking like Download's
 * by hand, which is exactly how it kept drifting. `DownloadPageCore` is the
 * real thing: the same `DownloadsHero`, the same paste card
 * (`DownloadBox surface="card"`), the same Explore/Wallpaper tiles, the same
 * Cloud storage card, the same stat tiles, the same Recent downloads list
 * `features/downloads/downloads-page.tsx` renders on `/downloads` — one
 * component, two call sites, so a change to either page's shared section
 * can no longer happen to only one of them.
 *
 * `showDisclaimer` is on here specifically: `/downloads` renders its own
 * `DownloadDisclaimer` further down, below the sections this component
 * shares, so passing it there would print the sentence twice. Landing has no
 * other place for it now that the hand-built CTA stack that used to carry it
 * is gone, so this is the one call site that turns it on.
 */
export async function Hero() {
  /*
    Two cached settings reads only. The wallpaper library (the last 10, for the Wallpapers card's rotation) and the
    Frenz AI promotion are no longer read here (owner, 2026-11-01: "the plan is to reduce the landing and Download
    weight" — the Wallpapers card is static, and Frenz AI is a plain glass row between the paste card and Batch
    download, features/downloads/frenz-ai-row.tsx).
  */
  const [platformStatus, multiLink, landing, studio, adDiscount, downloadCount, heroVideos, wallpaperTimes] = await Promise.all([
    getPlatformStatus(),
    // a cached settings read, so it adds no measurable time to the hero
    getMultiLinkSettings(),
    // the service-status warning switch (cached; the defaults — warning ON — while the database can't be reached)
    getLandingSettings(),
    // "More from Frenz Studio" links (cached; empty ⇒ no button)
    getStudioLinks(),
    // the live ad promotion's percentage for the "Advertise on Frenz" tag (null ⇒ no tag)
    getAdDiscount(),
    // owner 2026-12-03: the total downloads beside the platforms line (one count when the page is generated; null ⇒ none)
    getPublicDownloadCount(),
    // owner 2026-12-04: the two hero videos (cached; none ⇒ the hero as before)
    getHeroVideos(),
    // owner 2026-12-10: the newest wallpapers' publish times, for the Wallpapers cube's "+N new"
    getRecentWallpaperTimes(),
  ]);

  return (
    <section className="container px-3 pb-5 pt-[calc(var(--frenz-safe-top)+4.5rem)] text-foreground dark:text-white sm:pb-7 sm:pt-[calc(var(--frenz-safe-top)+5.5rem)]">
      <DownloadPageCore
        notice={landing.serviceNoticeEnabled ? <ServiceNotice /> : null}
        studio={<StudioMore links={visibleStudioLinks(studio)} />}
        adDiscount={adDiscount}
        wallpaperTimes={wallpaperTimes}
        downloadCount={downloadCount}
        platformStatus={platformStatus}
        showDisclaimer
        videoHero={publicHeroVideos(heroVideos).length > 0}
        multiLink={publicMultiLinkConfig(multiLink)}
        /* The ExoClick multi-format slot is LANDING ONLY — see the note at the
           placement. /downloads must not carry a second placeholder for the
           same zone. */
        multiFormatSlot
        /*
          🔴 NO INSTALL BANNER IN THE LANDING HERO (owner, 2026-08-25: "i think
          the install CTA in the landing hero is causing visual noise").

          It has MOVED, not gone: `SiteHeader landing` now renders
          `InstallHeaderCta` in the top bar, which is why that header gives up
          its wordmark text and its search trigger. Two install calls to action
          on one screen was the noise.

          /downloads keeps the banner — its header is the ordinary one, with a
          wordmark and a search field and no room for the group.
        */
        installBanner={false}
        /*
          🔴 FRENZ AI ON THE LANDING (owner, 2026-10-05: "the promo should replace
          rule, and replace the explore button in the landing page with the
          frenz ai promo showcase, and it should be very noticeable"). The
          2026-09-09 "AI not publicly exposed" rule is REPLACED: guests may open
          /ai (the welcome page); every tool behind it still asks them to sign in.
          2026-11-01: the door is the glass Frenz AI row under the paste card (frenz-ai-row.tsx).
        */
        showFrenzAi
        showStorage={false}
        hideEmptyStats
        /* owner 2026-10-09: no Earn at the top of the landing — the bottom nav's Earn tab is enough */
      />
    </section>
  );
}
