"use client";

import { adSoundForZone, setAdSound } from "@/features/ads-platform/serve/ad-sound";
import { obeySilentSwitchWhileAudible, playAd, soundOnFirstTap } from "@/lib/media/ad-sound-play";
import { track } from "@/lib/analytics/client";
import { allowWindowOpen } from "@/lib/monetization/popunder-guard";
import type { VastCreative } from "@/lib/monetization/vast";
import {
  effectiveSkipSeconds,
  skipRemainingSeconds,
  type VastInterstitialConfig,
} from "@/lib/monetization/vast-interstitial";

/**
 * The full-screen VAST stage.
 *
 * ── Plain DOM, deliberately, not React ────────────────────────────────────────
 *
 * It is invoked imperatively from a promise inside a click handler, so there is
 * no component tree to hang it from without inventing global state to bridge
 * them. Building it as DOM avoids that bridge entirely and, more importantly,
 * avoids the failure this feature already hit twice: a React parent that gates
 * visibility on the player's own callback puts the video in a `display:none`
 * subtree, where it measures 0x0, never plays, and never reports back. Nothing
 * here can re-render it out from under itself.
 *
 * It also means the lazy chunk is a few KB of DOM code rather than a component
 * plus its render dependencies.
 *
 * ── Every exit path is the same exit path ─────────────────────────────────────
 *
 * `finish()` is idempotent and is the only way out — skip, complete, error,
 * Escape, timeout and unmount all route through it, so the overlay, the video,
 * the listeners and the body lock cannot survive any of them.
 */

/**
 * `interrupted` (2026-11-27): the ad STARTED and then the network took it away — out of renditions mid-play, or no
 * playback progress for `STALL_ABORT_SECONDS` while it was meant to be playing. The impression was real, so callers that
 * only care whether it was seen treat it like `completed`; the download-complete ad (now played while the file
 * prepares) stops the download on it — owner: "if the ad is stopped by network … the download stops also".
 */
export type Outcome = "completed" | "skipped" | "error" | "interrupted";

/** A playing ad that makes no progress for this long (not paused, page visible) was stopped by the network. */
export const STALL_ABORT_SECONDS = 12;

/** Fire a tracking pixel. Image, not fetch: no CORS, no preflight, non-blocking. */
function pixel(urls: string[] | undefined) {
  for (const url of urls ?? []) {
    try {
      const img = new Image();
      img.referrerPolicy = "no-referrer-when-downgrade";
      img.src = url;
    } catch {
      /* Tracking must never break playback. */
    }
  }
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  🔴 REPORT THE VIDEO TO OUR OWN DASHBOARD, NOT ONLY TO THE NETWORK
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-02: "the hiltop vast video ad activity doesnt show in ad
 * impression in revenue and in life activity, only the banners show."
 *
 * Two analytics systems exist here and this player was in the wrong one.
 *
 *   • `/api/analytics/collect` → `analytics_events`. Product analytics: funnels,
 *     sessions, dwell. This is where `track("vast_started")` and its siblings go,
 *     and NOTHING on the revenue screen reads that table.
 *   • `/api/track` → `ad_impressions` / `ad_clicks` + the `events` feed. This is
 *     what `revenue-overview.tsx` counts and what the live activity feed lists.
 *
 * `AdSlot` posts to the second one, which is precisely why "only the banners
 * show". The VAST player posted only to the first, so every download-complete,
 * reward-gate, idle and batch video it has ever played was absent from the two
 * screens the owner reads — while being present in the funnel nobody was
 * looking at. Not a lost event: a filed-in-the-wrong-drawer one.
 *
 * The product `track()` calls stay exactly as they are. This is an ADDITION, so
 * the funnel keeps working and the revenue numbers start existing.
 *
 * ⚠️ IT MUST NEVER BE ABLE TO AFFECT PLAYBACK. `sendBeacon` is fire-and-forget
 * with no response to await and no promise to reject, and the whole call is
 * wrapped — an analytics failure taking down an ad that is mid-impression would
 * cost the exact revenue this exists to measure.
 */
function adBeacon(kind: "impression" | "click", zone: string, adId: string | undefined) {
  if (!zone) return;
  try {
    navigator.sendBeacon?.(
      "/api/track",
      new Blob([JSON.stringify({ kind, zone, adId: adId ?? null })], {
        type: "application/json",
      }),
    );
  } catch {
    /* Diagnostics must never break the thing they describe. */
  }
}

/**
 * Is this ad a STORY ad — "Sponsored", no upgrade pitch, a swipe or a side tap skips it (by the
 * Skip button's rule)? The between-media History ad always is. 🔴 And so is ANY full-screen video
 * on the History page (owner, 2026-10-16: "the history that shows like reward is when I scroll much
 * on history"): the idle moment opens there too, and it showed the download gate's chrome — the
 * countdown plus "Tired of ads? Go Pro" — over someone browsing their own saves.
 */
/** The History surfaces: the History page itself (bottom nav), the signed-in library and the guest library. */
const HISTORY_PATHS = ["/history", "/downloads", "/library"] as const;

export function isStoryAd(zone: string, pathname: string): boolean {
  return zone === "history_story_ad" || HISTORY_PATHS.some((h) => pathname === h || pathname.startsWith(`${h}/`));
}

export function showInterstitial({
  creative,
  config,
  zone,
  startSignal,
  onStarted,
  showImmediately = false,
}: {
  creative: VastCreative;
  config: VastInterstitialConfig;
  /**
   * The AD ZONE this moment serves — `download_complete`, `idle_interstitial`,
   * `batch_download_gate` and so on.
   *
   * Passed in rather than read off the creative because the CALLER is the thing
   * that knows: `request.ts` resolves it from the trigger, and a creative that
   * arrived from a cache or a wrapper chain may not carry it. It is what makes
   * the impression land in the right row of the per-zone revenue table instead
   * of an untraceable total.
   */
  zone: string;
  /** Aborts if the startup budget expires before the first frame plays. */
  startSignal: AbortSignal;
  onStarted: () => void;
  /**
   * Put the stage on screen NOW, with a loading state, instead of waiting for
   * the first frame.
   *
   * 🔴 THE DIFFERENCE IS WHETHER THE VISITOR ASKED FOR THIS.
   *
   * Owner, 2026-09-02: "the top quality download button still respond late."
   * Correct, and it was this. A GATE runs because someone tapped Download and
   * is holding their file behind it — so an invisible overlay means a button
   * that visibly does nothing for up to twelve seconds, which reads as broken.
   * They need to see that their tap registered.
   *
   * The AMBIENT and COMPLETION moments are the opposite case: nobody asked, the
   * app is usable underneath, and appearing before there is anything to show
   * would be the blank screen that was reported the same day. Those stay
   * invisible until `playing`.
   *
   * So the rule is not "show early" or "show late" — it is: show as soon as the
   * visitor is waiting on you, and not one moment before otherwise.
   */
  showImmediately?: boolean;
}): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    if (typeof document === "undefined") {
      resolve("error");
      return;
    }

    const fired = new Set<string>();
    /*
      The History viewer's ad between media (owner, 2026-10-16: "they shouldn't show as reward,
      they should be able to be skipped by swiping or tapping right or left"). It is a STORY ad, not
      a gate: labelled "Sponsored", no upgrade pitch, and a swipe or a tap on either side skips it —
      by the same rule as the Skip button (after the countdown, and only when the VAST response
      allows skipping), the rule the owner set for History ads on 2026-10-10.
    */
    const story = isStoryAd(zone, window.location.pathname);
    let lastSwipeAt = 0;
    let settled = false;
    let started = false;
    let countdownTimer: ReturnType<typeof setInterval> | null = null;
    /*
      🔴 A PAUSED AD STOPS ITS TIMER (owner, 2026-11-27: "if a video ad is paused the timer should stop counting, so
      users don't pause the ad all through the timer"). The wall-clock half of the skip countdown (its stall safety
      net) only counts time the ad was meant to be PLAYING: a pause, or the app sent to the background, is subtracted.
    */
    let pausedMs = 0;
    let pausedSince: number | null = null;
    const holdStart = () => {
      if (pausedSince === null) pausedSince = Date.now();
    };
    const holdEnd = () => {
      if (pausedSince !== null) {
        pausedMs += Date.now() - pausedSince;
        pausedSince = null;
      }
    };
    const heldMs = () => pausedMs + (pausedSince !== null ? Date.now() - pausedSince : 0);
    // stall watch: the last moment playback moved forward
    let lastProgressAt = 0;
    let lastPosition = 0;
    // declared here, assigned below, so `finish()` can always clean them up — whenever it runs
    let stallTimer: ReturnType<typeof setInterval> | null = null;
    let onVisibility: () => void = () => {};

    // ── Stage ────────────────────────────────────────────────────────────────
    const root = document.createElement("div");
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", "Advertisement");
    root.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:2147483000",
      "background:#000",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      // 100dvh so mobile browser chrome cannot crop the stage.
      "height:100dvh",
      "width:100vw",
      /*
        ═══════════════════════════════════════════════════════════════════
         🔴 MOUNTED INVISIBLE, REVEALED ON `playing`
        ═══════════════════════════════════════════════════════════════════

        Owner, 2026-09-02: "when vast triggers it shows blank for 5 secs
        before playing the video."

        Correct, and it is the cost of the budget split that fixed the
        zero-impression bug. Playback now gets up to 12s to start instead of
        being killed at 3s — which is what lets the impression fire at all —
        but the overlay used to appear the instant it was built, so that
        extra patience was spent showing the visitor a black rectangle.

        So the stage is built, laid out and loading from the first frame, and
        only made VISIBLE once the video actually reports `playing`. The
        member sees the app until there is a real ad to show, then the ad.
        Nobody watches a blank.

        ⛔ `opacity`, NEVER `display:none`. A `display:none` <video> is not
        laid out and browsers do not load it — a standing law in this
        codebase — so hiding it that way would guarantee the ad never starts
        and put the impression back at zero. `visibility:hidden` has the same
        risk on some engines. Opacity keeps the element live and decoding.

        `pointer-events:none` while invisible so an unrevealed overlay can
        never swallow a tap meant for the page underneath it.
      */
      "opacity:0",
      "pointer-events:none",
      "transition:opacity 180ms ease-out",
    ].join(";");

    const video = document.createElement("video");
    video.src = creative.mediaUrl;
    // with sound first (owner, 2026-11-01: video ads "play sound on default"); playAd below falls back to muted when the
    // browser refuses sound without a tap. Not `autoplay`: that would start it before the sound is decided.
    // sound only at Download complete, and un-muted before it plays (owner, 2026-12-01)
    video.muted = !adSoundForZone(zone);
    const releaseSession = obeySilentSwitchWhileAudible(video);
    video.playsInline = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");
    video.preload = "auto";
    video.style.cssText = "max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain";

    /*
      The loading state for a GATE. Only ever seen when `showImmediately` is
      set — i.e. when someone tapped Download and is waiting on us. It is a
      plain CSS ring rather than an asset or a library: this chunk is on the
      path between a tap and a file, and a spinner is not worth a request.
      Removed by `reveal()` the moment the first frame is up.
    */
    const spinner = document.createElement("div");
    spinner.setAttribute("aria-hidden", "true");
    spinner.style.cssText = [
      "position:absolute",
      "width:34px",
      "height:34px",
      "border-radius:999px",
      "border:3px solid rgba(255,255,255,.22)",
      "border-top-color:rgba(255,255,255,.9)",
      "animation:frenz-vast-spin 900ms linear infinite",
    ].join(";");
    if (!document.getElementById("frenz-vast-spin-kf")) {
      const kf = document.createElement("style");
      kf.id = "frenz-vast-spin-kf";
      kf.textContent = "@keyframes frenz-vast-spin{to{transform:rotate(360deg)}}";
      document.head.appendChild(kf);
    }

    const chrome = document.createElement("div");
    chrome.style.cssText = [
      "position:absolute",
      "top:calc(env(safe-area-inset-top,0px) + 12px)",
      "right:calc(env(safe-area-inset-right,0px) + 12px)",
      "left:calc(env(safe-area-inset-left,0px) + 12px)",
      "display:flex",
      "align-items:center",
      "justify-content:space-between",
      "gap:8px",
      "pointer-events:none",
    ].join(";");

    const badge = document.createElement("span");
    badge.textContent = story ? "Sponsored" : "Ad";
    badge.style.cssText =
      "background:rgba(0,0,0,.55);color:#fff;font:600 11px/1 system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;padding:6px 8px;border-radius:6px;backdrop-filter:blur(4px)";

    const skipBtn = document.createElement("button");
    skipBtn.type = "button";
    skipBtn.disabled = true;
    skipBtn.style.cssText =
      "pointer-events:auto;background:rgba(0,0,0,.6);color:#fff;font:600 13px/1 system-ui,sans-serif;padding:10px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.25);backdrop-filter:blur(6px);cursor:default";

    const mute = document.createElement("button");
    mute.type = "button";
    const showMute = () => {
      mute.textContent = video.muted ? "🔇" : "🔊";
      mute.setAttribute("aria-label", video.muted ? "Unmute ad" : "Mute ad");
    };
    showMute();
    video.addEventListener("volumechange", showMute);
    mute.style.cssText = [
      "position:absolute",
      "bottom:calc(env(safe-area-inset-bottom,0px) + 16px)",
      "right:calc(env(safe-area-inset-right,0px) + 16px)",
      "background:rgba(0,0,0,.6);color:#fff;border:0;border-radius:999px",
      "width:44px;height:44px;font-size:18px;cursor:pointer;backdrop-filter:blur(6px)",
    ].join(";");

    /*
      🔴 The skip control obeys the VAST response, not just the admin setting.

      `skippable` on the creative reflects what the ad allows. When the response
      says the ad may not be skipped, no control is shown at all — a button that
      claims to skip and does not is the deceptive pattern the brief forbids, and
      firing `complete` on a skip would be inventing a completion that never
      happened.
    */
    const maySkip = config.skipEnabled;

    /*
      The admin number is a CEILING, capped by the ad's own length — see
      `effectiveSkipSeconds`. Seeded from the VAST `<Duration>` so the very
      first paint already shows the right number, then re-derived on
      `loadedmetadata` once the real file's length is known.
    */
    /*
      🔴 THE VISITOR'S PLAN OUTRANKS THE ADMIN'S NUMBER.

      A Pro member's one permitted ad is the owner's 5-second completion video,
      and `/api/ads/vast` sends that hold on the creative itself because it
      is the only per-visitor response in this chain — the public ad config is a
      SHARED cache and cannot carry an entitlement. Absent (every free visitor)
      this is exactly the configured number, unchanged.
    */
    const configuredSeconds = creative.skipAfterSeconds ?? config.skipAfterSeconds;

    let skipAt = effectiveSkipSeconds({
      configuredSeconds,
      vastDurationSeconds: creative.durationSeconds,
    });
    let startedAtMs = 0;
    let remaining = skipAt;

    const paintSkip = () => {
      if (remaining > 0) {
        skipBtn.textContent = `Skip in ${remaining}`;
        skipBtn.disabled = true;
        skipBtn.style.cursor = "default";
        skipBtn.style.opacity = "0.75";
      } else {
        skipBtn.textContent = "Skip →";
        skipBtn.disabled = false;
        skipBtn.style.cursor = "pointer";
        skipBtn.style.opacity = "1";
      }
    };

    // ── The single exit ──────────────────────────────────────────────────────
    const finish = (outcome: Outcome) => {
      if (settled) return;
      settled = true;
      if (countdownTimer) clearInterval(countdownTimer);
      if (stallTimer) clearInterval(stallTimer);
      document.removeEventListener("visibilitychange", onVisibility);
      releaseSession();
      try {
        video.pause();
        // Release the media so the file stops downloading the moment we are done.
        video.removeAttribute("src");
        video.load();
      } catch {
        /* teardown must never throw */
      }
      document.removeEventListener("keydown", onKey);
      startSignal.removeEventListener("abort", onAbort);
      /*
        🔴 `close` / `closeLinear`, but ONLY for an ad that was actually seen and
        did not run to its end. A `complete` already reported the good ending, and
        an overlay that never revealed was never a viewable ad — reporting a close
        for either would put events in the network's stats that never happened.
      */
      if (started && outcome !== "completed") {
        pixel(creative.tracking.close);
        pixel(creative.tracking.closeLinear);
      }
      root.remove();
      document.documentElement.style.overflow = prevOverflow;
      /*
        🔴 ONLY GIVE FOCUS BACK IF WE EVER TOOK IT. An overlay that was never
        revealed never moved focus, and yanking it to whatever happened to be
        active when the ad was requested would interrupt someone who has been
        using the page normally for the whole (invisible) attempt.
      */
      if (started) previouslyFocused?.focus?.();
      resolve(outcome);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Escape only works once skipping is genuinely permitted — otherwise it
      // would be a hidden bypass of the rule the visible control obeys.
      if (story || (maySkip && remaining <= 0)) doSkip();
    };
    const onAbort = () => finish("error");
    const doSkip = () => {
      // 🔴 a History story ad has no timer (owner, 2026-11-30: "the history shouldn't have a timer, it should be able
      // to be swiped away … non should be a timer") — it moves on at any moment; the countdown is the download moments'
      if (!story && (!maySkip || remaining > 0)) return;
      // A skip is NOT a completion: fire the VAST skip pixel if the response
      // carried one, and never `complete`.
      pixel(creative.tracking.skip);
      track("vast_skipped", { at: Math.round(video.currentTime) });
      finish("skipped");
    };

    skipBtn.addEventListener("click", doSkip);
    mute.addEventListener("click", () => {
      video.muted = !video.muted;
      // the person's choice holds for every ad this session (ads-platform/serve/ad-sound.ts)
      setAdSound(!video.muted);
      showMute();
      if (!video.muted) void video.play().catch(() => {});
      /*
        Both directions reported. An UNMUTE is the single strongest engagement
        signal a video ad has — the visitor chose to hear it — and several
        networks price on it, so leaving it unsent is leaving money uncounted.
      */
      pixel(video.muted ? creative.tracking.mute : creative.tracking.unmute);
    });

    /**
     * Show the stage. Idempotent, and the ONLY thing that makes this overlay
     * visible, lock the page or take focus — see the note at the mount.
     */
    const reveal = () => {
      root.style.opacity = "1";
      root.style.pointerEvents = "auto";
      spinner.remove();
      document.documentElement.style.overflow = "hidden";
      skipBtn.focus?.();
      /*
        🔴 THE REST OF THE VAST EVENT SET (owner, 2026-09-02: "make the all vast
        events count of hiltop impression and clicks stat").

        `creativeView` is the "the creative was displayed" beacon and it is
        distinct from `<Impression>` — some networks reconcile billable views
        against it, and firing only the impression leaves that column empty.
        `fullscreen`/`playerExpand` are literally true here: this player is a
        full-screen takeover, so reporting anything else would be the lie.

        Fired from `reveal()` rather than from `playing` so they cannot go out
        while the overlay is still invisible — the same rule the impression
        follows, for the same reason.
      */
      pixel(creative.tracking.creativeView);
      pixel(creative.tracking.fullscreen);
      pixel(creative.tracking.playerExpand);
    };

    /*
      The pause / background bookkeeping (2026-11-27). A pause the visitor made, or the browser made because the app
      went to the background, holds the timer; playing again releases it. Leaving the app pauses the ad outright, so it
      cannot keep "playing" unseen; coming back resumes it.
    */
    video.addEventListener("pause", () => {
      if (started && !video.ended) holdStart();
    });
    video.addEventListener("playing", () => {
      holdEnd();
      lastProgressAt = Date.now();
    });
    onVisibility = () => {
      if (!started || settled) return;
      if (document.visibilityState === "hidden") {
        holdStart();
        try {
          video.pause();
        } catch {
          /* already paused */
        }
      } else {
        holdEnd();
        lastProgressAt = Date.now();
        void video.play().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    /*
      The network stopping the ad (2026-11-27). Meant to be playing — started, not paused, the page visible — and the
      position has not moved for STALL_ABORT_SECONDS: the stream is gone. `interrupted`, so the download it was paying
      for stops too (the caller decides; most ads just close).
    */
    stallTimer = setInterval(() => {
      if (!started || settled || pausedSince !== null || document.visibilityState === "hidden") return;
      if (video.currentTime > lastPosition + 0.05) {
        lastPosition = video.currentTime;
        lastProgressAt = Date.now();
        return;
      }
      if (lastProgressAt && Date.now() - lastProgressAt > STALL_ABORT_SECONDS * 1000) {
        track("vast_error", { reason: "stalled", at: Math.round(video.currentTime) });
        finish("interrupted");
      }
    }, 1000);

    video.addEventListener("playing", () => {
      if (started) return;
      started = true;
      /*
        🔴 REVEAL FIRST, THEN COUNT THE IMPRESSION. The pixel means "a human
        saw a frame of this ad", so it must not go out before the frame is on
        screen. One statement apart, and in this order for that reason.
      */
      reveal();
      onStarted();
      pixel(creative.impressions);
      pixel(creative.tracking.start);
      track("vast_started", {});
      /*
        🔴 THE SAME MOMENT AS THE NETWORK'S PIXEL, DELIBERATELY.

        Our impression count has to mean what Hilltop's means or the two numbers
        can never be reconciled — and reconciling them is the whole reason the
        owner reads both screens. So it fires here, after `reveal()`, on the
        first frame that is actually on screen: not on request, not on load, and
        not on `canplay`. Counting any earlier would inflate our side against
        theirs and make the gap look like their under-reporting.
      */
      adBeacon("impression", zone, creative.adId);
      if (maySkip && !story) {
        startedAtMs = Date.now();
        paintSkip();
        /*
          Recomputed from playback position each tick rather than decremented.
          A decrementing counter cannot react to what this timer now has to
          react to: a `loadedmetadata` that shortens `skipAt`, and a stall that
          should stop the countdown advancing. `skipRemainingSeconds` owns both
          rules (and its wall-clock floor is what stops a dead stream trapping
          the visitor behind a skip that never unlocks).
        */
        countdownTimer = setInterval(() => {
          remaining = skipRemainingSeconds({
            skipAtSeconds: skipAt,
            playedSeconds: video.currentTime,
            // paused / backgrounded time never counts (2026-11-27)
            elapsedSeconds: (Date.now() - startedAtMs - heldMs()) / 1000,
          });
          paintSkip();
          if (remaining === 0 && countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
          }
        }, 250);
      }
    });

    /*
      The real file's length, which outranks the VAST's claim about it. An
      ExoClick or Ad Manager response that declares 30s and delivers a 6s file
      would otherwise hold the skip control 24 seconds past the end of the ad.
    */
    video.addEventListener("loadedmetadata", () => {
      skipAt = effectiveSkipSeconds({
        configuredSeconds,
        vastDurationSeconds: creative.durationSeconds,
        mediaDurationSeconds: video.duration,
      });
      if (!started) remaining = skipAt;
      if (maySkip) paintSkip();
    });

    video.addEventListener("timeupdate", () => {
      // The view beacon — driven by real playback position, fired once each.
      for (const p of creative.progress) {
        const key = `p${p.offsetSeconds}`;
        if (video.currentTime >= p.offsetSeconds && !fired.has(key)) {
          fired.add(key);
          pixel([p.url]);
        }
      }
      const total = creative.durationSeconds || video.duration;
      if (!total || !Number.isFinite(total)) return;
      for (const [at, ev] of [
        [0.25, "firstQuartile"],
        [0.5, "midpoint"],
        [0.75, "thirdQuartile"],
      ] as const) {
        if (video.currentTime >= total * at && !fired.has(ev)) {
          fired.add(ev);
          pixel(creative.tracking[ev]);
        }
      }
    });

    video.addEventListener("ended", () => {
      pixel(creative.tracking.complete);
      track("vast_completed", {});
      finish("completed");
    });
    /*
      ═══════════════════════════════════════════════════════════════════════
       🔴 A DEAD CODEC MUST NOT COST THE IMPRESSION
      ═══════════════════════════════════════════════════════════════════════

      The impression and `start` pixels fire from `playing`, which is correct —
      a pixel sent before the first frame is a lie the network can charge back.
      The consequence is that a rendition this device cannot DECODE loses the
      whole ad silently: no impression, no start, no error the network sees,
      and a dashboard reading exactly zero.

      That was not hypothetical. HilltopAds ships webm/mp4/flv of every creative
      at identical dimensions, `pickMedia` was picking by height alone, and with
      all three the same height the first in document order won — the WebM.
      Every WebKit browser (so every iOS browser) refuses it. `pickMedia` now
      ranks MP4 first, and this is the second line of defence: whatever the
      server chose, if the element cannot play it, walk the remaining
      renditions before giving up.

      Only ONE `error` pixel is ever sent, on the last rendition, because the
      ad has only failed once no rendition is left.
    */
    let nextMedia = 0;
    video.addEventListener("error", () => {
      const fallback = creative.fallbacks?.[nextMedia];
      /*
        ═══════════════════════════════════════════════════════════════════════
         🔴 A MID-PLAYBACK FAILURE IS NOT THE END OF THE AD.
        ═══════════════════════════════════════════════════════════════════════

        Owner, 2026-09-02: "the download completed vast doesnt play, it just
        show the vast image for seconds and play for few seconds before going
        out."

        That is this handler. The fallback branch used to be guarded by
        `!started`, so renditions were only ever tried BEFORE the first frame —
        once playback had begun, any media error tore the whole overlay down.

        And a mid-stream error is exactly what this creative's delivery invites:
        the media 302s from silent-basis.pro to an IP-addressed CDN and is
        served as 206 partial content, so the stream can die several seconds in,
        after the poster and the opening have already been shown. The visitor
        sees a picture, a few seconds of video, and then the ad vanishes.

        Continuing from the current position is the right response: the
        impression has already been counted, the visitor is already watching,
        and the remaining renditions are the same ad in another container.
      */
      if (fallback) {
        nextMedia++;
        // Resume where the failure happened rather than restarting the ad.
        const resumeAt = started ? video.currentTime : 0;
        track("vast_media_fallback", { to: fallback.type, index: nextMedia, resumedAt: Math.round(resumeAt) });
        video.src = fallback.url;
        video.load();
        if (resumeAt > 0) {
          // `loadedmetadata` is the earliest point a seek is honoured; once
          // only, so a second failure cannot stack handlers.
          video.addEventListener(
            "loadedmetadata",
            () => {
              try {
                if (Number.isFinite(video.duration) && resumeAt < video.duration) video.currentTime = resumeAt;
              } catch {
                /* seeking is an optimisation — restarting the rendition is still better than closing */
              }
            },
            { once: true },
          );
        }
        void video.play().catch(() => {});
        return;
      }

      pixel(creative.tracking.error);
      track("vast_error", { reason: "media", started });
      /*
        Out of renditions. If playback had already begun, the impression is
        counted and the visitor genuinely saw the ad — so this is a truncated
        view, not a no-fill, and `finish` is told which. Closing is right either
        way: there is nothing left to show.
      */
      // a truncated view after a real start: the network took it away (2026-11-27 — the caller decides what that costs)
      finish(started ? "interrupted" : "error");
    });

    if (creative.clickThrough) {
      const click = document.createElement("button");
      click.type = "button";
      click.setAttribute("aria-label", "Visit advertiser");
      click.style.cssText = "position:absolute;inset:0;background:transparent;border:0;cursor:pointer";
      click.addEventListener("click", () => {
        // a swipe that ends on the ad is a skip gesture, never a visit
        if (story && Date.now() - lastSwipeAt < 500) return;
        pixel(creative.clickTracking);
        // Our own click counter, beside the network's. See `adBeacon`.
        adBeacon("click", zone, creative.adId);
        track("vast_click", { zone });
        /* An intentional click on an ad is a real click the network should be
           paid for — the guard blocks pop-unders, not advertising. */
        allowWindowOpen();
        window.open(creative.clickThrough!, "_blank", "noopener,noreferrer");
      });
      root.appendChild(video);
      root.appendChild(click);
    } else {
      root.appendChild(video);
    }

    if (story) {
      /*
        The outer 30% on each side, as in the story viewer; the centre stays the advertiser's. No timer on either
        (owner, 2026-11-30). Left moves on. The FIRST right tap opens the ad's card — full screen, the ad paused under
        it, with Visit — and the SECOND moves on, the History viewer's rule for every ad. A network ad's link is the
        network's click tracker, so it is never fetched for a preview (that would count a click nobody made): the
        card shows the ad's own paused frame and the Visit button.
      */
      let card: HTMLDivElement | null = null;
      const openCard = () => {
        if (card) {
          doSkip();
          return;
        }
        try {
          video.pause();
        } catch {
          /* already paused */
        }
        card = document.createElement("div");
        card.setAttribute("data-ad-visit-card", "");
        card.style.cssText =
          "position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;justify-content:flex-end;background:linear-gradient(to top,rgba(0,0,0,.95),rgba(0,0,0,.55) 55%,rgba(0,0,0,.35));color:#fff;padding:0 20px calc(env(safe-area-inset-bottom,0px) + 20px);font-family:system-ui,sans-serif";
        const title = document.createElement("p");
        title.textContent = "Sponsored";
        title.style.cssText = "margin:0;font:700 22px/1.2 system-ui,sans-serif";
        card.appendChild(title);
        if (creative.clickThrough) {
          const visit = document.createElement("button");
          visit.type = "button";
          visit.textContent = "Visit advertiser  ›";
          visit.style.cssText =
            "position:relative;z-index:2;margin-top:16px;min-height:52px;width:100%;border:0;border-radius:12px;background:linear-gradient(90deg,#6366f1,#7c3aed);color:#fff;font:600 15px/1 system-ui,sans-serif;cursor:pointer";
          visit.addEventListener("click", (e) => {
            e.stopPropagation();
            pixel(creative.clickTracking);
            adBeacon("click", zone, creative.adId);
            track("vast_click", { zone });
            allowWindowOpen();
            window.open(creative.clickThrough!, "_blank", "noopener,noreferrer");
          });
          card.appendChild(visit);
        }
        for (const side of ["left", "right"] as const) {
          const next = document.createElement("button");
          next.type = "button";
          next.setAttribute("aria-label", "Next");
          next.style.cssText = `position:absolute;top:0;bottom:calc(env(safe-area-inset-bottom,0px) + 96px);${side}:0;width:30%;background:transparent;border:0;cursor:pointer`;
          next.addEventListener("click", doSkip);
          card.appendChild(next);
        }
        root.appendChild(card);
      };
      for (const side of ["left", "right"] as const) {
        const zoneBtn = document.createElement("button");
        zoneBtn.type = "button";
        zoneBtn.setAttribute("aria-label", side === "right" ? "About this ad" : "Skip ad");
        zoneBtn.style.cssText = `position:absolute;top:calc(env(safe-area-inset-top,0px) + 72px);bottom:calc(env(safe-area-inset-bottom,0px) + 72px);${side}:0;width:30%;background:transparent;border:0;pointer-events:auto;cursor:pointer`;
        zoneBtn.addEventListener("click", side === "right" ? openCard : doSkip);
        root.appendChild(zoneBtn);
      }
      let from: { x: number; y: number } | null = null;
      root.addEventListener("pointerdown", (e) => void (from = { x: e.clientX, y: e.clientY }), true);
      root.addEventListener(
        "pointerup",
        (e) => {
          if (!from) return;
          const dx = e.clientX - from.x;
          const dy = e.clientY - from.y;
          from = null;
          if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy)) {
            lastSwipeAt = Date.now();
            doSkip();
          }
        },
        true,
      );
    }

    /*
      ═══════════════════════════════════════════════════════════════════════
       "TIRED OF ADS?" — the upgrade offer, at the bottom of the ad
      ═══════════════════════════════════════════════════════════════════════

      Owner, 2026-09-02: "put an tired of ad upgrade to pro button at the bottom
      of the reward vast video."

      This is the one moment the pitch is genuinely earned: the visitor is
      looking at the thing Pro removes. Same destination and the same promise as
      the `TiredOfAds` banner elsewhere (/pricing), so the offer is one message
      wherever it appears.

      🔴 ONLY WHEN THE SERVER SAYS SO. `offerUpgrade` is decided from the plan in
      `/api/ads/vast`, never inferred here — a Pro member DOES still see one
      ad (the 5s completion video), and selling them the plan they already bought
      inside it would be the worst copy on the site. Absent is treated as false,
      so a stale client cannot show it either.

      An <a>, not a button with `window.open`: a real link is what a WebView, a
      long-press and a middle-click all understand, and it needs no popup
      permission. `pointer-events:auto` because the chrome layer around it is
      deliberately transparent to taps, and it is appended AFTER the click-through
      layer so the advertiser's own click target cannot sit on top of it.
    */
    if (creative.offerUpgrade && !story) {
      const upgrade = document.createElement("a");
      upgrade.href = "/pricing";
      upgrade.textContent = "Tired of ads? Go Pro";
      upgrade.style.cssText = [
        "position:absolute",
        "left:50%",
        "transform:translateX(-50%)",
        "bottom:calc(env(safe-area-inset-bottom,0px) + 18px)",
        "pointer-events:auto",
        "display:inline-flex",
        "align-items:center",
        "gap:6px",
        "padding:10px 16px",
        "border-radius:999px",
        "background:linear-gradient(90deg,#2563eb,#7c3aed)",
        "color:#fff",
        "font:600 12.5px/1 system-ui,sans-serif",
        "letter-spacing:.01em",
        "text-decoration:none",
        "box-shadow:0 8px 24px -10px rgba(124,58,237,.9)",
        "white-space:nowrap",
      ].join(";");
      upgrade.addEventListener("click", () => {
        track("ad_upgrade_click", { zone: creative.adId ?? null });
      });
      root.appendChild(upgrade);
    }

    chrome.appendChild(badge);
    // a story ad carries no "Skip in N" — it has no timer (2026-11-30)
    if (maySkip && !story) chrome.appendChild(skipBtn);
    root.appendChild(chrome);
    // the speaker everywhere: sound starts on its own only at Download complete; elsewhere the visitor may turn it on (owner, 2026-12-01)
    root.appendChild(mute);

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.documentElement.style.overflow;
    document.body.appendChild(root);
    /*
      🔴 A GATE APPEARS THE INSTANT IT IS ASKED FOR.

      Owner: "the top quality download button still respond late." The download
      is held behind this promise, so an invisible overlay meant a button that
      did nothing visible for up to twelve seconds. The stage goes up now, with
      the spinner, and the video fades in over it when it starts.

      The scroll lock comes with it — this one IS blocking the visitor, so the
      page underneath genuinely should not scroll. Focus still waits for
      `reveal()`: there is nothing to skip yet.
    */
    if (showImmediately) {
      root.appendChild(spinner);
      root.style.opacity = "1";
      root.style.pointerEvents = "auto";
      document.documentElement.style.overflow = "hidden";
    }
    document.addEventListener("keydown", onKey);
    startSignal.addEventListener("abort", onAbort);
    if (maySkip) paintSkip();

    /*
      🔴 THE SCROLL LOCK AND THE FOCUS MOVE WAIT FOR THE REVEAL TOO.

      Both are things the visitor can FEEL. Locking the page the moment an
      invisible overlay mounts would freeze scrolling for up to 12 seconds
      while nothing is on screen — a worse bug than the blank it replaced —
      and stealing focus to a skip button nobody can see would strand a
      keyboard or screen-reader user in a dialog that is not there yet.

      Both are applied by `reveal()`, which runs from the `playing` handler.
    */

    /*
      Autoplay can still be refused. That is not an error the visitor should pay
      for — the startup budget in `request.ts` is already running, and when it
      expires `onAbort` tears this down and the download proceeds.
    */
    void playAd(video, adSoundForZone(zone)).then((r) => {
      if (r === "blocked") track("vast_error", { reason: "autoplay-blocked" });
      // the sound was held back: the visitor's first tap turns it on (owner, 2026-12-02)
      if (r === "muted" && adSoundForZone(zone)) soundOnFirstTap(video);
    });
  });
}
