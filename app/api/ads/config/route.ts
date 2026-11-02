import { NextResponse } from "next/server";

import {
  getNetworkCapabilities,
  getRewardNetworks,
} from "@/lib/monetization/reward-networks-store";
import { resolveRewardNetwork } from "@/lib/monetization/reward-networks";
import {
  HILLTOP_BANNER_SLOTS,
  parseHilltopTag,
  parseHilltopVastUrl,
} from "@/lib/monetization/hilltop";
import { publicAdsterraSmartlink, publicDirectLink } from "@/lib/monetization/direct-link";
import { publicSpotPopunder } from "@/lib/monetization/spot-popunder";
import { getMonetizationSettings, normalizeSkipSeconds } from "@/lib/monetization/settings";
import { CDN_BUCKET_CACHE_CONTROL } from "@/lib/net/cdn-bucket";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public, non-user-specific ad behaviour config the client needs before an ad
 * fills — currently just the admin-set interstitial skip delay. Kept off the
 * per-zone `/api/ads` response because it is global, not per-slot, and the
 * interstitial needs it whether or not a creative ends up filling. Cached
 * briefly so it costs about nothing.
 */
/**
 * Clamp an admin-set countdown.
 *
 * A stored value outside the sane range — hand-edited, or written by an older
 * build — must not become a 10-minute ad the visitor cannot escape. Falls back
 * to the default rather than to zero: zero would silently give the feature away
 * for free, which is the opposite of what the setting is for.
 */
function clampSeconds(raw: unknown, fallback: number, max: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(0, Math.round(raw)));
}

export async function GET() {
  const [settings, rewardNetworks, capabilities] = await Promise.all([
    getMonetizationSettings(),
    getRewardNetworks(),
    getNetworkCapabilities(),
  ]);

  return NextResponse.json(
    {
      /* The interstitial config the lazy client module reads once per page load.
         Public and non-user-specific, exactly like the skip delay beside it. */
      vastInterstitial: settings.vastInterstitial,
      /*
        HILLTOPADS, parsed to a bare `https` loader URL and never as markup —
        the same rule as every other pasted snippet on this endpoint.

        `hilltopBanner` is a PLACED unit and may appear in several positions:
        their loader inserts the creative where its own script tag sits, so each
        placement is its own request. There is no batch and no placeholder, so
        none of the one-zone-per-placement machinery above applies to it.

        `hilltopVideoSlider` places ITSELF and is loaded once per page.
      */
      /*
        🔴 THE MASTER SWITCH IS APPLIED HERE, NOT IN THE CLIENT.

        Owner's brief: "HilltopAds = OFF must mean: Remove/disable only
        HilltopAds placements. All other networks continue normally."

        Resolving it server-side makes that literal — with the switch off the
        tags are not in the payload at all, so no HilltopAds URL reaches a
        browser and nothing on the page can load one even by mistake. A client
        that checked a flag would still be shipping the credentials to every
        visitor and relying on itself to not use them. Every other network's
        entry on this endpoint is untouched by it.
      */
      hilltop: settings.hilltop,
      /*
        🔴 A TAG PER PLACEMENT, resolved server-side into one map (owner,
        2026-09-01: "all pages should have a separate ad link slot").

        Each placement gets its OWN tag when one is configured, and falls back to
        the shared `hilltopBannerSnippet` when it is not — so an operator holding
        one tag today keeps working and can split them one at a time.

        `hilltopBanner` stays in the payload for the same reason: it is what a
        placement without its own tag resolves to, and removing it would blank
        every slot the moment this shipped.
      */
      /*
        Each in-page slot's tag, already resolved to the PRODUCT it is set to —
        the banner tag, or the in-page video (slider) tag. Resolved here so the
        client never has to know which snippet field a slot reads.
      */
      // The in-page slot modes, so a slot knows whether to render a unit or to
      // open the interstitial when it is reached.
      hilltopSlotSource: settings.hilltop.slotSource,
      hilltopBanners: settings.hilltop.enabled
        ? Object.fromEntries(
            HILLTOP_BANNER_SLOTS.map((id) => [
              id,
              parseHilltopTag(
                settings.hilltop.slotSource?.[id] === "slider"
                  ? settings.hilltopVideoSliderSnippet
                  : settings.hilltopSnippets?.[id] || settings.hilltopBannerSnippet,
              ),
            ]),
          )
        : {},
      hilltopBanner: settings.hilltop.enabled ? parseHilltopTag(settings.hilltopBannerSnippet) : null,
      hilltopVideoSlider: settings.hilltop.enabled
        ? parseHilltopTag(settings.hilltopVideoSliderSnippet)
        : null,
      hilltopVast: settings.hilltop.enabled ? parseHilltopVastUrl(settings.hilltopVastUrl) : null,
      // The wallpaper download-started hold. Public and non-user-specific, like
      // every other gate duration on this endpoint.
      wallpaperGateSeconds: clampSeconds(settings.wallpaperGateSeconds, 10, 60),
      // How long without interaction before the idle interstitial fires.
      idleInterstitialSeconds: clampSeconds(settings.idleInterstitialSeconds, 5, 600),
      // The gesture interstitial's own skip and cooldown — see the notes in
      // lib/monetization/settings.ts for why it does not share the others'.
      ambientSkipSeconds: clampSeconds(settings.ambientSkipSeconds, 5, 60),
      ambientCooldownSeconds: clampSeconds(settings.ambientCooldownSeconds, 300, 3600),
      /*
        Which network pays for which reward moment (owner, 2026-08-25), plus the
        one runtime fact the client cannot work out for itself.

        Public and non-user-specific, exactly like the skip delay beside it:
        knowing that the multi-link gate runs a GPT slot is not a secret — the
        GPT script is visible in the page anyway. Offerium's readiness arrives
        as a plain BOOLEAN and never its credentials; `offeriumConfigured`
        checks two server-only env secrets, and this endpoint is the seam
        precisely so the client never needs them.
      */
      rewardNetworks,
      offeriumConfigured: capabilities.offeriumConfigured,
      // the top-quality download gate, resolved by the server's own rule — for the static landing page (2026-10-27), which runs no React to resolve it
      hdDownloadNetwork: resolveRewardNetwork("hd_download", rewardNetworks, capabilities).network,
      interstitialSkipSeconds: normalizeSkipSeconds(settings.interstitialSkipSeconds),
      // Monetag Direct Link: null unless Monetag is on and the admin set a URL. Public, like every tag here.
      monetagDirectLink: publicDirectLink(settings.monetagDirectLink, settings.monetag === true),
      // Adsterra Smartlink (2026-10-24): a SEPARATE backup at the same spots, on its own switch — and, since 2026-10-30, only
      // while the Adsterra network switch is on (owner: "turned off adsterra general but the reward X button is still
      // showing the ad"). Off is off for every Adsterra format.
      adsterraSmartlink: publicAdsterraSmartlink(settings.adsterraSmartlink, settings.adsterra === true),
      // The spot pop-under (the main format at the direct-link spots; the link is its backup) — Monetag or Adsterra, the
      // admin's pick: the parsed tag, null when off — and each network's master switch must be on (Monetag's, Adsterra's).
      monetagSpotPopunder: publicSpotPopunder(settings.monetagSpotPopunder, settings.monetag === true, settings.adsterra === true),
      // The per-moment switches (wallpaper downloads, history video watches).
      // Public and non-user-specific, like the skip delay — the client needs
      // them before an ad fills to know whether to arm the trigger at all.
      interstitialWallpaper: settings.interstitialWallpaper === true,
      interstitialHistoryVideo: settings.interstitialHistoryVideo === true,
      // Batch downloads: free, paid for by an ad before and a short one after.
      interstitialBatchDownload: settings.interstitialBatchDownload === true,
      batchGateSeconds: clampSeconds(settings.batchGateSeconds, 30, 60),
      batchCompleteSeconds: clampSeconds(settings.batchCompleteSeconds, 5, 30),
      completeAfterRewardSeconds: clampSeconds(settings.completeAfterRewardSeconds, 7, 30),
      // Reward-ad quality tier — see lib/monetization/reward-policy.ts.
      rewardTopTierCount: clampSeconds(settings.rewardTopTierCount, 2, 10),
      rewardVideoTopTierSeconds: clampSeconds(settings.rewardVideoTopTierSeconds, 30, 60),
      rewardImageAudioTopTierSeconds: clampSeconds(settings.rewardImageAudioTopTierSeconds, 5, 30),
      rewardImageAudioSkipAfterSeconds: clampSeconds(settings.rewardImageAudioSkipAfterSeconds, 5, 30),
      // Server-verified reward-session gate (lib/monetization/reward-sessions.ts).
      // Daily limits stay server-only; the client only needs to know whether to
      // arm the flow at all.
      rewardDownloadHdEnabled: settings.rewardDownloadHdEnabled !== false,
      rewardDownloadBatchEnabled: settings.rewardDownloadBatchEnabled !== false,
    },
    /*
      🔴 `private`, AND THAT IS THE WHOLE POINT — DO NOT "OPTIMISE" IT BACK.

      Owner, 2026-09-03: "i turned off hiltop main switch but i still see the
      landing video slider." The switch was off, the settings row was correct,
      and this endpoint was already returning `hilltop.enabled:false` with every
      tag nulled. A cold browser rendered no Hilltop at all
      (scripts/hilltop-master-switch-probe.mjs). Their browser was reading a
      config from before they flipped it.

      Measured on production: this route asked for `public, max-age=60` and the
      response actually served was `public, max-age=7200`. Cloudflare sits in
      front and rewrites the browser TTL of everything it caches — /api/monetag
      asked for 15 and was served 7200 too. Two hours is the real propagation
      time of every ad switch in the admin panel, which is why changes here have
      repeatedly looked like they "didn't take".

      Cloudflare only caches `public`. `private` is BYPASSED and the header
      below survives intact — verified against /api/ads, which has always sent
      `private, max-age=10` and is the one ad endpoint that was never affected.
      So the fix is to opt out of the CDN for the settings payload specifically.

      The cost is bounded and small: a tiny JSON body, one origin hit per visitor
      per minute at worst, off a settings read that is already cached in-process.
      An ad switch that takes two hours to reach anyone is not worth a CDN hit.

      A permanent fix at the edge exists and is better, but it is not in this
      repo: Cloudflare → Caching → Configuration → Browser Cache TTL → "Respect
      Existing Headers". Do that and this can go back to `public`.

      ── 2026-10-05: BACK ON THE CDN, WITHOUT THE TWO HOURS ─────────────────
      The private header made EVERY page view an origin invocation for one
      global answer (owner: "nothing should EVER consume Vercel unless a user
      has clicked"). The client now asks for `?b=<5-minute bucket>`, so the URL
      changes every five minutes and Cloudflare's 7200 s browser-TTL rewrite
      cannot pin an old config past one bucket. Inside a bucket the Vercel CDN
      answers (s-maxage). An admin switch is live within five minutes, not two
      hours, and not one invocation per visitor. See lib/net/cdn-bucket.ts.
    */
    { headers: { "Cache-Control": CDN_BUCKET_CACHE_CONTROL } },
  );
}
