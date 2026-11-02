import { createAdminClient } from "@/lib/supabase/admin";

import { DEFAULT_ADSTERRA_SMARTLINK, DEFAULT_DIRECT_LINK, normalizeAdsterraSmartlink, normalizeDirectLink, type AdsterraSmartlinkConfig, type DirectLinkConfig } from "./direct-link";
import { DEFAULT_SPOT_POPUNDER, normalizeSpotPopunder, type SpotPopunderConfig } from "./spot-popunder";

import { AD_ZONES, type AdZoneId } from "./ad-schema";
import { HILLTOP_BANNER_SLOTS } from "./hilltop";
import { DEFAULT_HILLTOP, normalizeHilltop, type HilltopConfig } from "./hilltop-config";
import {
  DEFAULT_VAST_INTERSTITIAL,
  INTERSTITIAL_SKIP_OPTIONS,
  normalizeVastInterstitial,
  type VastInterstitialConfig,
} from "./vast-interstitial";
import {
  isMonetagAdType,
  isMonetagPlacementId,
  isMonetagSurfaceId,
  type MonetagPlacement,
  type MonetagUnit,
} from "./monetag";

/**
 * Global monetization switches, stored in the `settings` table under key
 * `monetization` so an admin can flip whole subsystems on/off from the
 * dashboard without a redeploy. Mirrors the pricing / plan-limits pattern.
 *
 * Defaults: everything ON (the historical behaviour), so an unconfigured site
 * behaves exactly as before.
 */

export interface MonetizationSettings {
  /** Google AdSense units (banners, and the video placements). */
  adsense: boolean;
  /**
   * AdSense publisher id (`ca-pub-…`) for the SITE-LEVEL script.
   *
   * ── Why this is separate from an ad unit's `ad_client` ────────────────────
   *
   * AdSense asks for two different things and they are easy to confuse. An ad
   * UNIT has a publisher id AND a slot id, and renders where you place it. The
   * snippet AdSense gives you to verify a site — and to run Auto ads — has a
   * publisher id and NO slot, belongs in `<head>` on every page, and renders
   * nothing by itself.
   *
   * The ad-placement form only accepted the first shape, so there was nowhere
   * to put the verification snippet at all. This is that field.
   */
  adsensePublisherId: string;
  /**
   * The literal contents of `/ads.txt`.
   *
   * Stored rather than generated because the line AdSense issues ends with a
   * verification hash unique to the account — `google.com, pub-…, DIRECT,
   * f08c47fec0942fa0` — which cannot be derived from the publisher id. Held as
   * free text so additional networks' lines can be pasted in alongside it,
   * which is exactly how ads.txt is meant to be used.
   */
  adsTxt: string;
  /**
   * Site-ownership verification meta tags, as `name|content` pairs, one per line.
   *
   * ── Why this exists ───────────────────────────────────────────────────────
   *
   * Every ad network verifies ownership, and each offers the same three or four
   * methods: a file at the site root, a meta tag, or a DNS record. The FILE
   * method is the one that cannot be supported here — Monetag/PropellerAds asks
   * for `sw.js` in the root directory, and that path is already the Frenz
   * service worker. Overwriting it would destroy offline caching, push
   * notifications, background sync and the installed-app experience, to verify
   * an ad account.
   *
   * The meta-tag method costs one line in `<head>` and conflicts with nothing,
   * so it is the one this site supports, generically, for any network.
   *
   * ── Structured pairs, not raw HTML ────────────────────────────────────────
   *
   * Stored as `name|content` and rendered into a real `<meta>` element rather
   * than injected as markup. An admin-only free-text field that reaches `<head>`
   * unescaped is a stored-XSS primitive with extra steps — and one compromised
   * or careless admin session should not be able to put a script on every page.
   */
  verificationTags: string;
  /**
   * The Google tag: a GA4 measurement id, a Google Ads conversion id, or a
   * Tag Manager container id. One field, because Google's own installer emits
   * the same snippet shape for all three and only the id differs.
   *
   * Stored as the ID ONLY, never as pasted markup. Google's install page hands
   * you a block of <script> to copy, and accepting that verbatim would put an
   * admin-editable script on every page of the site — a stored-XSS primitive
   * with a friendly name. The id is validated against the real formats and the
   * snippet is rendered from a template here, exactly as `verificationTags`
   * takes name/content pairs rather than raw <meta> markup.
   *
   *   G-XXXXXXXXXX   GA4
   *   AW-XXXXXXXXX   Google Ads
   *   GTM-XXXXXXX    Tag Manager
   */
  googleTagId: string;
  /** Adsterra networks. */
  adsterra: boolean;
  /** PropellerAds networks. */
  propellerads: boolean;
  /**
   * Monetag — a single site-wide "Multitag" that serves all Monetag formats
   * (in-page push, interstitial, vignette, etc.) from one script. The owner's
   * chosen network alongside AdSense (Adsterra/PropellerAds retired).
   */
  monetag: boolean;
  /**
   * The Monetag Multitag <script> snippet, pasted verbatim from the Monetag
   * dashboard. It is PARSED server-side into a structured <script> (src +
   * data-zone) — never injected as raw markup — so an admin field can't become a
   * stored-XSS primitive. Also satisfies Monetag's "code" verification method,
   * because the tag is server-rendered where Monetag's crawler can see it. The
   * FILE method (sw.js at root) is impossible here — that path is the PWA service
   * worker. See features/monetization/monetag-script.tsx.
   */
  monetagSnippet: string;
  /**
   * Per-type Monetag tags, beyond the primary Multitag above.
   *
   * Monetag's formats — In-Page Push, Push Notifications, Vignette Banner, OnClick
   * / Popunder — are each a separate self-placing site-level `<script>` with its
   * own `data-zone`, distinct from Adsterra's banner-shaped units. Each entry is
   * `{ type, snippet }`; the snippet is PARSED (never injected) at render time by
   * `MonetagScript` via `resolveMonetagTags`. All are gated by the `monetag`
   * master switch. See lib/monetization/monetag.ts.
   */
  monetagUnits: MonetagUnit[];
  /** The Multitag (all formats) on or off, apart from the master switch (2026-10-16). Default on. */
  monetagMultitagEnabled: boolean;
  /**
   * Whether Monetag shows on every page (the default) or only the selected
   * surfaces. When false, `monetagSurfaces` lists where it may appear.
   */
  monetagAllPages: boolean;
  /**
   * The page surfaces Monetag may show on when `monetagAllPages` is false —
   * surface ids from `MONETAG_SURFACES` (home / downloader / content / info /
   * app). Matched on the client against the current path. See monetag.ts.
   */
  monetagSurfaces: string[];
  /**
   * Moment placements: a Monetag tag to load at a specific moment (after a
   * download, on the HD reward, a full-screen interstitial, idle, return, back-
   * swipe). One tag per moment; loaded lazily on the client when the moment fires.
   * See lib/monetization/monetag.ts and features/monetization/monetag-placements.tsx.
   */
  monetagPlacements: MonetagPlacement[];
  /**
   * How many times the In-Page Push TAG may load per visitor per local day.
   *
   * 🔴 THIS IS OUR CEILING, NOT MONETAG'S, AND IT IS A REVENUE DIAL.
   *
   * It was added as a fixed 5 to stop the push showing too often, and then went
   * looking like a Monetag problem: with the tag loading once per DOCUMENT
   * (features/monetization/use-monetag-inpage-push.ts), an installed PWA that a
   * visitor keeps open all day produces ONE load, and five is a hard stop for
   * anyone who relaunches more than that. Neither number is visible anywhere,
   * so a low impression count reads as the network's fault.
   *
   * Configurable so the owner owns it. 0 disables the cap entirely.
   */
  monetagInPagePushDailyLimit: number;
  /** Monetag Direct Link (owner, 2026-10-16): one URL, opened at random once per
   *  session from the wallpaper download area and the result card's preview.
   *  See lib/monetization/direct-link.ts. Off until the admin sets a URL. */
  monetagDirectLink: DirectLinkConfig;
  /** Monetag Pop-under at the same spots — the MAIN format there, the direct link its backup (owner, 2026-10-23).
   *  See lib/monetization/spot-popunder.ts. Pre-filled with the owner's tag. */
  monetagSpotPopunder: SpotPopunderConfig;
  /** Adsterra Smartlink at the same spots — a SEPARATE backup with its own switch, chance and spots (owner, 2026-10-24).
   *  See lib/monetization/direct-link.ts. Off until the admin sets it up. */
  adsterraSmartlink: AdsterraSmartlinkConfig;
  /* ── Offerium (rewarded / offerwall) ──────────────────────────────────────
     Owner, 2026-08-23: "put a slot in admin dashboard where I can set up all
     Offerium API, SDK, and all."

     🔴 PUBLIC CONFIG ONLY. Everything in this block is safe to reach a browser
     — an SDK URL and the ids that identify the publisher/placement are sent to
     the ad network by the client anyway, so they are not secrets.

     The SECRETS — the API key and the postback signing secret — deliberately do
     NOT live here and must never be added to this interface. This settings
     object is persisted in a database row an admin edits, and the fields chosen
     from it are served publicly by /api/ads/config; a signing secret in that
     path is a forged-reward primitive, because anyone holding it can mint a
     "reward completed" callback. They belong in server-only environment
     variables (OFFERIUM_API_KEY / OFFERIUM_POSTBACK_SECRET) read exclusively in
     server code — see lib/monetization/offerium.ts.

     ⚠️ NOT YET WIRED TO A LIVE INTEGRATION. These fields are the admin surface
     and the storage for it; no Offerium SDK is loaded and no postback is
     verified yet, because that requires Offerium's official publisher
     documentation (their exact SDK URL shape, callback parameters and signature
     scheme) which has not been supplied. Inventing an endpoint or a signature
     format would produce something that silently fails against the real
     service, so the integration point is left explicit and unbuilt rather than
     guessed. `offeriumConfigured()` below is what any future call site must
     gate on. */
  /** Master switch. Off = no Offerium code loads and no reward is offered. */
  offerium: boolean;
  /**
   * The SDK/script URL Offerium gives the publisher, pasted verbatim from their
   * dashboard. Stored rather than hard-coded so a change of SDK host or version
   * is an admin edit, not a deploy. Validated as an https URL before use.
   */
  offeriumSdkUrl: string;
  /** Public publisher/app identifier from the Offerium dashboard. */
  offeriumPublisherId: string;
  /** Public placement/zone identifier for the rewarded unit. */
  offeriumPlacementId: string;
  /**
   * What the admin wants to happen when Offerium is unavailable — it fails to
   * load, times out, or a reward cannot be verified. NEVER grants the reward:
   * "allow" means fall back to the normal, non-rewarded download rules for that
   * item, which is the safe default because a broken ad network must not lock a
   * visitor out of content they could otherwise have. "block" keeps the gate
   * closed and shows a retry.
   */
  offeriumFallback: "allow" | "block";

  /** Affiliate offers on the download-result page. */
  affiliates: boolean;
  /** Curated "Recommended Tools" sections (homepage/footer/sidebar/blog). */
  recommendedTools: boolean;
  /**
   * Allow interstitial / full-page units — the idle and download-complete
   * placements, and any `video` unit.
   *
   * Defaults OFF. These are the most intrusive placements on the site and
   * turning them on should be a deliberate act, not something inherited by a
   * site that never configured anything.
   */
  interstitial: boolean;
  /**
   * How long (seconds) before an interstitial can be skipped: 0 = skip
   * immediately, or 5 / 10 for a countdown first. Applies to the download-flow
   * interstitial (idle / after N downloads / after N history watches). Only 0, 5
   * and 10 are offered in the admin; any other value is clamped on read.
   */
  interstitialSkipSeconds: number;
  /**
   * Full-screen interstitial after every 2nd wallpaper download, on the
   * standalone /wallpapers page and the download page's Wallpapers section.
   *
   * Its own switch rather than riding on `interstitial`: a wallpaper download
   * is a different moment from a video download, and an operator running one
   * should not be forced to run the other. Like `interstitial`, it defaults OFF
   * — the most intrusive placements are opt-in, never inherited.
   */
  interstitialWallpaper: boolean;
  /**
   * Full-screen interstitial when the 2nd video watched from download history
   * FINISHES. Fires on the natural end of a clip only, never mid-watch.
   */
  interstitialHistoryVideo: boolean;
  /**
   * Batch (multi-item) downloads are FREE, paid for by a full-screen ad before
   * the batch runs and a short one after it finishes.
   *
   * Owner (2026-08-09): batch used to be a Pro gate. An upgrade prompt earns
   * nothing from the overwhelming majority who will never buy; an ad earns
   * something from all of them and still lets them have the feature. Pro
   * members skip both ads, which is what they are paying for.
   *
   * Defaults OFF like every other interstitial: the most intrusive placements
   * are opt-in, never inherited by a site that configured nothing.
   */
  interstitialBatchDownload: boolean;
  /**
   * Seconds before the PRE-batch ad can be skipped (owner: 30). Separate from
   * `interstitialSkipSeconds` because this one is the price of the feature
   * rather than an interruption, and a 30-second countdown on an idle ad would
   * be intolerable.
   */
  batchGateSeconds: number;
  /** Seconds before the POST-batch ad can be skipped (owner: 5). */
  batchCompleteSeconds: number;
  /**
   * Seconds before the download-COMPLETE ad can be skipped WHEN A REWARD VIDEO
   * ALREADY PLAYED AT THE START of that same download.
   *
   * Owner, 2026-09-02: "when a download started reward video is shown, the
   * download completed video vast should [be] in a different lesser timer from
   * normal download completed 15secs timer."
   *
   * 🔴 IT IS A SEPARATE NUMBER BECAUSE IT IS A DIFFERENT BARGAIN. The normal
   * completion ad is the only thing that visitor watched, so 15s is a fair
   * price for the file. If they have ALREADY sat through a gate video to unlock
   * a batch or a top-quality format, charging them the full 15s again turns one
   * download into ~45 seconds of advertising and is how people learn to close
   * the tab. This is the discount for having already paid once.
   *
   * Applies only to `download-complete`. `batchCompleteSeconds` is untouched —
   * the batch's own closing ad already had its own shorter number.
   */
  completeAfterRewardSeconds: number;
  /**
   * How many of a download's highest-quality format options (per media kind)
   * count as "top tier" for the reward-ad gate below — owner, 2026-08-16:
   * "the top 2 highest quality". Formats are already sorted best-first per
   * kind, so this is just how many leading entries count.
   */
  rewardTopTierCount: number;
  /**
   * Seconds a top-tier VIDEO download's reward ad must run before it unlocks
   * — owner: "All videos must show a 30 seconds ad to download the top 2
   * highest quality videos". Never skippable (`skipAfterSec` is always null
   * for this one, matching the existing size-gated first ad).
   */
  rewardVideoTopTierSeconds: number;
  /**
   * Seconds a top-tier IMAGE/AUDIO download's reward ad runs — owner: "image
   * and audio download shouldn't show 30 seconds reward ad… only a 5 sec ad
   * that can be skipped after 5sec". Distinct from the video duration because
   * the owner explicitly wants a shorter ad for these two kinds.
   */
  rewardImageAudioTopTierSeconds: number;
  /**
   * Seconds before the image/audio top-tier ad's Skip control appears.
   * Kept separate from the duration above so an admin can set, say, a longer
   * ad that's still skippable at 5s, without the two being forced equal.
   */
  rewardImageAudioSkipAfterSeconds: number;
  /**
   * Allow pop-under / OnClick units (the `pop` format).
   *
   * Defaults OFF, unlike the original switch which defaulted ON. These take
   * over the visitor's next click, so running them has to be a deliberate act
   * rather than something a site inherits by never configuring anything.
   *
   * ⚠️ Turning this on while an AdSense application is under review is the most
   * common reason a site is rejected — Google prohibits units that interfere
   * with navigation, and a reviewer meeting a pop-under is meeting exactly
   * that. Both can be configured here; running them together is a real risk to
   * the AdSense account.
   */
  popunder: boolean;
  /**
   * HILLTOPADS — MultiTag Banner 300x250 (owner, 2026-09-01: "exoclick is
   * complicated, we will switch to hiltop ad … set up the ad to be used in
   * those places where exoclick are used").
   *
   * ONE field for every banner position, and that is safe here in a way it
   * never was for ExoClick. Hilltop has no `<ins>` placeholder and no batched
   * multi-zone request: its loader inserts the creative wherever its own script
   * tag sits, so each placement is an independent request and the same tag may
   * stand in several positions. The one-zone-per-placement rule that governs
   * every ExoClick field above is an ExoClick rule about its batch — see
   * lib/monetization/hilltop.ts.
   *
   * Their dashboard calls this "MultiTag: Banner 300x250 (support desktop and
   * mobile)" — an amplified banner that serves several formats through one tag.
   */
  hilltopBannerSnippet: string;
  /**
   * HILLTOPADS — MultiTag Video Slider (owner, 2026-09-01: "we will also use
   * hiltop vast video and video slider too").
   *
   * SITE-LEVEL, not a slot. The slider places ITSELF — it slides into a corner
   * of the viewport on the network's own schedule — so it is loaded once per
   * page like the Monetag site tag and the AdSense script, and it has no
   * position for an operator to choose. Giving it a slot would be an admin
   * control whose output renders nowhere.
   */
  hilltopVideoSliderSnippet: string;
  /**
   * HilltopAds BEHAVIOUR — the master switch, the per-placement switches, the
   * frequency caps, the timeout and the mobile/desktop rules.
   *
   * Kept apart from the two snippet fields above so a placement can be switched
   * off without deleting the tag behind it. See lib/monetization/hilltop-config.ts.
   */
  hilltop: HilltopConfig;
  /**
   * HILLTOPADS — the Video: VAST 3.0 tag URL (owner, 2026-09-01, with the URL).
   *
   * A URL, not a snippet: their VAST product is a plain endpoint the PLAYER
   * calls, with no script and no placement of its own. It is stored here so the
   * Hilltop video placements can reach it without an operator having to
   * hand-build an ads row for every zone that wants one — and it is deliberately
   * ONE url, because a VAST tag is not tied to a position the way a banner is.
   */
  hilltopVastUrl: string;
  /**
   * How long the wallpaper DOWNLOAD-STARTED gate holds before it can be
   * dismissed (owner, 2026-09-01: "reduce wallpaper download started interstilla
   * from 30secs to 10 secs and put in admin dashboard where i can always set
   * it").
   *
   * Its own setting because it was not one: the gate took a `seconds` prop with
   * a hard-coded default and no caller passed it, so the only way to change the
   * wallpaper hold was to edit the component. Every other gate on the site is
   * admin-set, and this is the one a visitor meets most often.
   *
   * ⚠️ Still a CEILING, not a floor. `useAdGateCountdown` opens the gate the
   * moment the creative ends and targets the creative's own length when it is
   * shorter — the owner's standing rule from 2026-08-30 ("skipable when the ad
   * finishes in the ad network, admin timer set up should only be a fallback").
   */
  wallpaperGateSeconds: number;
  /**
   * Seconds without interaction before the IDLE interstitial fires (owner,
   * 2026-09-01: "it triggers very late, it should be 5secs or setable in the
   * admin dashboard").
   *
   * It was a hard-coded 45 in triggers.tsx, which is a long time to sit still on
   * a phone — long enough that the moment looked broken rather than rare.
   *
   * ⚠️ LOW NUMBERS ARE AGGRESSIVE. At 5 seconds, with the interstitial cooldown
   * at 0, a reader who stops scrolling to read something meets a full-screen ad.
   * That is the owner's call to make, which is exactly why it is a setting — but
   * the back-swipe and return triggers share this placement, so the effective
   * frequency is higher than this number alone suggests.
   */
  idleInterstitialSeconds: number;
  /**
   * Skip delay for the GESTURE interstitial — idle, back-swipe and return
   * (owner, 2026-09-01: "idle interstilla, backswipe and return to site should
   * be skipable, it shouldnt be 15secs like others").
   *
   * Shorter than the download moments on purpose: those are the price of a file
   * the visitor asked for, and this one interrupts them doing nothing in
   * particular. The same ad held for the same time is a very different bargain
   * in the two cases.
   */
  ambientSkipSeconds: number;
  /**
   * Cooldown for the GESTURE interstitial alone (owner: "only those gesture
   * alone alone should have a cooldown of 5minutes").
   *
   * Every other moment follows the shared `vastInterstitial.cooldownMs`, which
   * is 0 so repeated downloads always get their ad. This one does not, because
   * a gesture the visitor makes constantly would otherwise mean a takeover every
   * few seconds.
   */
  ambientCooldownSeconds: number;
  /**
   * A HilltopAds banner tag PER PLACEMENT (owner, 2026-09-01: "i want all pages
   * should have a separate ad link slot and serving at once in different pages
   * so when it shows in landing page, it should still show in other pages and
   * doesnt disappear on navigates").
   *
   * 🔴 ONE ZONE ASKED FOR FROM SEVERAL PAGES IS STILL ONE ZONE. Hilltop does not
   * batch the way ExoClick does, so two placements do not cancel each other out
   * — but a single zone still carries its own capping and its own reporting, so
   * "did the landing earn this, or the history page" is unanswerable and a cap
   * hit on one surface is a blank on the others. A tag per placement fixes both.
   *
   * Falls back to `hilltopBannerSnippet` for any placement with no tag of its
   * own, so an operator with a single tag today keeps working and can split
   * them one at a time rather than all at once.
   */
  hilltopSnippets: Partial<Record<string, string>>;
  /** Full-screen VAST interstitial behaviour. See lib/monetization/vast-interstitial.ts. */
  vastInterstitial: VastInterstitialConfig;
  /**
   * Whether HD/top-tier downloads require a server-verified reward session at
   * all. Off skips the reward-session flow entirely — `preview-card.tsx` falls
   * back to the plain (still ad-gated-by-tier-and-duration) download.
   */
  rewardDownloadHdEnabled: boolean;
  /** Same switch for batch downloads. See `features/downloader/batch-ad-gate.tsx`. */
  rewardDownloadBatchEnabled: boolean;
  /**
   * Free-plan HD reward claims per day. `0` = unlimited (the starting value —
   * owner, 2026-08-16: "unlimited while testing, cap later"). Enforced
   * server-side via `lib/rate-limit.ts`'s `consumeDaily`, identical convention
   * to every other daily cap in this codebase (wallpapers, general downloads).
   */
  rewardHdDailyLimit: number;
  /** Free-plan batch reward claims per day. `0` = unlimited. */
  rewardBatchDailyLimit: number;
  /**
   * Whether the post-download "Review video" preview requires its own reward
   * session (GPT rewarded ad, owner 2026-08-16 spec) — a second, independent
   * monetization moment from the HD download unlock, never auto-chained to it.
   */
  rewardDownloadPreviewEnabled: boolean;
  /** Free-plan preview reward claims per day. `0` = unlimited. */
  rewardPreviewDailyLimit: number;
}
export const DEFAULT_MONETIZATION: MonetizationSettings = {
  adsense: true,
  /*
    Empty by default. A publisher id is account-specific, so a hardcoded one
    would either be wrong or would quietly attribute another site's traffic —
    and an empty value means no script is emitted at all, which is the correct
    behaviour for a site that has not set one up.
  */
  adsensePublisherId: "",
  adsTxt: "",
  verificationTags: "",
  googleTagId: "",
  /*
    Adsterra + PropellerAds default OFF (owner, 2026-07-26: "use just Monetag and
    AdSense"). They remain fully wired so a site can re-enable them from the admin,
    but a fresh site now leans on AdSense + Monetag. Monetag itself defaults off
    until its Multitag snippet is pasted in the admin.
  */
  adsterra: false,
  propellerads: false,
  monetag: false,
  monetagSnippet: "",
  monetagUnits: [],
  // Back-compat: an existing site keeps showing Monetag everywhere until the
  // owner narrows it. `monetagSurfaces` only applies when this is false.
  monetagMultitagEnabled: true,
  monetagAllPages: true,
  monetagSurfaces: [],
  monetagPlacements: [],
  /*
    Raised from the original hard-coded 5. Five was chosen when the concern was
    the push appearing too often; the measured problem since is the opposite,
    and the architecture already limits a whole PWA session to a single load.
  */
  monetagInPagePushDailyLimit: 20,
  monetagDirectLink: DEFAULT_DIRECT_LINK,
  monetagSpotPopunder: DEFAULT_SPOT_POPUNDER,
  adsterraSmartlink: DEFAULT_ADSTERRA_SMARTLINK,
  /* Offerium ships OFF and unconfigured. It stays off until an admin pastes
     real values AND the server-side secrets exist — see `offeriumConfigured`. */
  offerium: false,
  offeriumSdkUrl: "",
  offeriumPublisherId: "",
  offeriumPlacementId: "",
  offeriumFallback: "allow",
  affiliates: true,
  recommendedTools: true,
  interstitial: false,
  interstitialSkipSeconds: 5,
  interstitialWallpaper: false,
  interstitialHistoryVideo: false,
  interstitialBatchDownload: false,
  batchGateSeconds: 30,
  batchCompleteSeconds: 5,
  /* Half the normal 15s completion hold: enough to still be an ad, short
     enough that a gated download does not become a minute of advertising. */
  completeAfterRewardSeconds: 7,
  rewardTopTierCount: 2,
  rewardVideoTopTierSeconds: 30,
  rewardImageAudioTopTierSeconds: 5,
  rewardImageAudioSkipAfterSeconds: 5,
  popunder: false,
  hilltopBannerSnippet: "",
  hilltopVideoSliderSnippet: "",
  hilltop: DEFAULT_HILLTOP,
  hilltopVastUrl: "",
  wallpaperGateSeconds: 10,
  idleInterstitialSeconds: 5,
  ambientSkipSeconds: 5,
  ambientCooldownSeconds: 300,
  hilltopSnippets: {},
  vastInterstitial: DEFAULT_VAST_INTERSTITIAL,
  rewardDownloadHdEnabled: true,
  rewardDownloadBatchEnabled: true,
  rewardHdDailyLimit: 0,
  rewardBatchDailyLimit: 0,
  rewardDownloadPreviewEnabled: true,
  rewardPreviewDailyLimit: 0,
};


/** Keep only well-formed Monetag units (known type + string snippet), capped. */
export function normalizeMonetagUnits(value: unknown): MonetagUnit[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (u): u is MonetagUnit =>
        !!u && isMonetagAdType((u as MonetagUnit).type) && typeof (u as MonetagUnit).snippet === "string",
    )
    .slice(0, 20)
    .map((u) => ({
      type: u.type,
      snippet: u.snippet.slice(0, 4000),
      // Absent means on — every unit stored before the switch existed must keep
      // serving. Only an explicit false turns a format off.
      ...(u.enabled === false ? { enabled: false } : {}),
    }));
}

/** Keep one well-formed placement per moment (known moment + string snippet). */
export function normalizeMonetagPlacements(value: unknown): MonetagPlacement[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: MonetagPlacement[] = [];
  for (const p of value) {
    const moment = (p as MonetagPlacement)?.moment;
    const snippet = (p as MonetagPlacement)?.snippet;
    if (!isMonetagPlacementId(moment) || typeof snippet !== "string" || seen.has(moment)) continue;
    seen.add(moment);
    out.push({ moment, snippet: snippet.slice(0, 4000) });
  }
  return out;
}

/** Interstitial skip delays offered in the admin (seconds). */
// 2026-10-10: one skip delay for every full-screen ad — defined in the client-safe vast-interstitial module
export { INTERSTITIAL_SKIP_OPTIONS };

/** Clamp a stored skip value to an offered option (defends against bad data). */
export function normalizeSkipSeconds(value: unknown): number {
  const n = Number(value);
  return (INTERSTITIAL_SKIP_OPTIONS as readonly number[]).includes(n) ? n : 5;
}

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

let cache: { at: number; value: MonetizationSettings } | null = null;
/*
  Short, because this gates whether an ad shows at all.

  `setMonetizationSettings` clears the cache on the instance that handled the
  save, but on a multi-instance deploy every OTHER instance keeps its copy until
  this expires — so this TTL is the real ceiling on "I turned Adsterra off and
  it is still showing". Sixty seconds made the switch feel broken; ten keeps the
  query cheap while making the change effectively immediate.
*/
const TTL_MS = 10_000;

/**
 * Settings, plus whether they are REAL.
 *
 * ── Why the distinction has to exist (owner, 2026-08-10) ─────────────────────
 * `getMonetizationSettings()` swallows every failure and returns the defaults.
 * For every caller that decides whether to SHOW an ad that is the right
 * behaviour: a database blip should not paint an ad frame, and defaults are the
 * safe direction.
 *
 * `/ads.txt` is the one caller where it is exactly backwards. There, defaults
 * mean an empty `adsTxt`, which the route reported as 404 — and a 4xx tells
 * Google the file authoritatively does not exist, a verdict it then keeps for
 * days. So one unlucky second of Supabase trouble showed up as "Ads.txt status:
 * Not found" against a setting that was saved and a file that served perfectly
 * on every manual check afterwards.
 *
 * A caller that must not confuse "nothing configured" with "could not read"
 * uses this; everything else keeps the simpler function below.
 */
/*
  The last AdSense publisher id this instance actually READ successfully.

  Purely a degraded-path aid for `/ads.txt`. The settings cache has a TTL and is
  dropped on write, so once it lapses a failed read leaves the route with nothing
  to serve but a 503 — and a 503 is not a record. The publisher id, unlike the
  rest of settings, is an identity that changes roughly never, so remembering the
  last one seen costs nothing and means an outage that begins AFTER this instance
  has served one request cannot take the file away.

  Deliberately not part of `cache`: it must outlive the TTL and outlive
  invalidation, and it is never used while a fresh read is available.
*/
let lastKnownPublisherId = "";

/** The last successfully-read publisher id, or "" if this instance never read one. */
export function lastKnownAdsensePublisherId(): string {
  return lastKnownPublisherId;
}

/*
  ── 🔴 THE PUBLISHER ID IS ALSO BUILT IN (2026-09-21) ────────────────────────

  Owner, 2026-09-20: "my AdSense ads.txt is showing not found for 5 to 7 days."
  Audited from outside as Google's own user agents, the file answered 200 with
  the record every time — and the settings row, the env var and the last-known
  id are ALL empty on a cold serverless instance during a database blip, which
  is the one moment /ads.txt still answered 503 (Supabase's API gateway was
  degraded from 09-17). Google fetches ads.txt about once a day; one 503 at that
  moment is a day of "not found", and every manual check afterwards succeeds.

  A publisher id is public — it is in the file and on every page's AdSense
  script — so keeping it in the build is not a secret and is the one source
  that exists on every instance at every moment. Settings win, then the env
  var, then the last id read, then this. Change it here when the account changes.
*/
export const BUILT_IN_ADSENSE_PUBLISHER_ID = "pub-7009025003206297";

/** The publisher id compiled into the build — the last resort, never blank in production. */
export function builtInAdsensePublisherId(): string {
  return BUILT_IN_ADSENSE_PUBLISHER_ID;
}

export interface MonetizationRead {
  settings: MonetizationSettings;
  /** True when the stored settings could not be read and these are defaults. */
  degraded: boolean;
}

export async function readMonetizationSettings(): Promise<MonetizationRead> {
  if (cache && Date.now() - cache.at < TTL_MS) return { settings: cache.value, degraded: false };
  /*
    No Supabase configured is NOT degraded — it is a complete, correct answer
    for a deployment that has no settings store. Only a failed read is degraded.
  */
  if (!hasSupabase) return { settings: DEFAULT_MONETIZATION, degraded: false };
  try {
    const db = createAdminClient();
    const { data, error } = await db
      .from("settings")
      .select("value")
      .eq("key", "monetization")
      .maybeSingle();
    /*
      🔴 `error` was previously destructured away and ignored, so a failed query
      fell through to the merge and produced defaults that looked like a
      successful read of an unconfigured site. That is the whole bug, in one
      discarded variable.
    */
    if (error) return { settings: DEFAULT_MONETIZATION, degraded: true };
    const merged: MonetizationSettings = {
      ...DEFAULT_MONETIZATION,
      ...((data?.value ?? {}) as Partial<MonetizationSettings>),
    };
    // Normalise the Monetag units: a stored array can carry bad data (an unknown
    // type, a non-string snippet), and a malformed entry must degrade to nothing
    // rather than reach the head unparsed.
    merged.monetagUnits = normalizeMonetagUnits(merged.monetagUnits);
    // Keep only known surface ids, so a stale/garbage entry can't widen scope.
    merged.monetagSurfaces = Array.isArray(merged.monetagSurfaces)
      ? merged.monetagSurfaces.filter(isMonetagSurfaceId)
      : [];
    merged.monetagPlacements = normalizeMonetagPlacements(merged.monetagPlacements);
    /*
      A stored blob can carry a string, a negative, or nonsense. Clamped rather
      than rejected: an out-of-range value must not silently become "no ads".
      0 is meaningful (no cap) and is preserved.
    */
    {
      const raw = Number(merged.monetagInPagePushDailyLimit);
      merged.monetagInPagePushDailyLimit = Number.isFinite(raw)
        ? Math.min(500, Math.max(0, Math.round(raw)))
        : DEFAULT_MONETIZATION.monetagInPagePushDailyLimit;
    }
    // A row saved before the direct link existed has no key; a hand edit may carry anything.
    merged.monetagDirectLink = normalizeDirectLink(merged.monetagDirectLink);
    merged.monetagSpotPopunder = normalizeSpotPopunder(merged.monetagSpotPopunder);
    merged.adsterraSmartlink = normalizeAdsterraSmartlink(merged.adsterraSmartlink);
    /*
      Same reason as the line above: a settings row written before HilltopAds
      existed carries no `hilltop` key, and every consumer reads fields off it.
      Normalising here means no caller has to defend against a partial object.
    */
    merged.hilltop = normalizeHilltop(merged.hilltop);
    /*
      Keep only known placement keys, and only real strings — this map is
      admin-written free text and every value becomes a script URL candidate.
    */
    {
      const raw = (merged.hilltopSnippets ?? {}) as Record<string, unknown>;
      const clean: Partial<Record<string, string>> = {};
      for (const id of HILLTOP_BANNER_SLOTS) {
        if (typeof raw[id] === "string" && raw[id].trim()) clean[id] = raw[id] as string;
      }
      merged.hilltopSnippets = clean;
    }
    // Clamped on READ as well as on write: a hand-edited blob must never reach
    // the player as a negative timeout or a 10-minute skip timer.
    merged.vastInterstitial = normalizeVastInterstitial(merged.vastInterstitial);
    cache = { at: Date.now(), value: merged };
    if (merged.adsensePublisherId.trim()) lastKnownPublisherId = merged.adsensePublisherId.trim();
    return { settings: merged, degraded: false };
  } catch {
    return { settings: DEFAULT_MONETIZATION, degraded: true };
  }
}

/** Effective global monetization settings (defaults + admin overrides). */
export async function getMonetizationSettings(): Promise<MonetizationSettings> {
  return (await readMonetizationSettings()).settings;
}

/** Admin: persist the global monetization switches. */
export async function setMonetizationSettings(s: MonetizationSettings): Promise<void> {
  const db = createAdminClient();
  await db.from("settings").upsert({ key: "monetization", value: s }, { onConflict: "key" });
  cache = null;
}
