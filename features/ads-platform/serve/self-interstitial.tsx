"use client";

import { Check, Crown, Plus, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { EligibleAd } from "@/lib/ads-platform/eligibility";
import { useUser } from "@/features/auth/use-user";
import { useCloseViaDirectLink } from "@/features/monetization/use-direct-link";
import { useProOffer } from "@/features/monetization/use-pro-offer";
import { adCloseSpot } from "@/lib/monetization/direct-link";
import { loadAdsConfig } from "@/lib/monetization/ads-config-client";
import { DEFAULT_VAST_INTERSTITIAL, normalizeVastInterstitial } from "@/lib/monetization/vast-interstitial";
import { adMaySound } from "@/lib/media/ad-sound-play";
import { holdDownloadingNow, releaseDownloadingNow } from "@/lib/social/downloading-now-hold";
import { cn } from "@/lib/utils";

import { trackAdEvent, type AdView } from "../ad-events-client";
import { visitAd } from "./ad-detail-store";
import { AdVisitCard, useAdOg } from "./ad-visit-card";

/** How far a finger must travel for a swipe to move on (the History viewer's ad). */
const SWIPE_PX = 50;
/** buffering this long while meant to be playing = the network took the ad away (as the network player's STALL_ABORT_SECONDS) */
const STALL_ABORT_MS = 12_000;
/** the countdown ticks once a second; the ring drains over the same second */
const TICK_MS = 1000;
/** the countdown ring (2026-12-14 redesign): a 44 px circle, its stroke on radius 19 */
const RING_R = 19;
const RING_C = 2 * Math.PI * RING_R;

// the sign-up sheet a guest gets from the Pro button — loaded only when one taps it
const GuestSignInPrompt = dynamic(() => import("@/features/downloads/guest-sign-in-prompt").then((m) => m.GuestSignInPrompt), { ssr: false });

// loaded only when a full-screen ad opens — a page that never shows one never fetches it
const FullscreenAd = dynamic(() => import("./fullscreen-video-ad").then((m) => m.FullscreenAd), { ssr: false });

/**
 * A full-screen paid ad — INTERSTITIAL, DOWNLOAD_COMPLETED_INTERSTITIAL, and
 * the sponsor video beside an AI save (REWARD_VIDEO).
 *
 * Never a trap (§37/§38), with one owner-set exception:
 *   · 🔴 2026-10-10 (owner: "make interstitial ad to be skipped after 5 seconds
 *     or any set by admin, 5 secs as default"): close, Escape, a backdrop tap
 *     wait out a short countdown — the admin's "Seconds before an
 *     ad can be skipped" (Monetization → VAST interstitial, 0–30 s, default 5),
 *     so every interstitial follows one setting. It is shown and announced. A
 *     REWARD video has no countdown — it never gates anything (below). A
 *     creative that FAILS still closes at once — nobody waits on a broken ad
 *   · focus moves to the close button and goes back where it was
 *   · the page under it does not scroll while it is open
 *   · the video is muted, pauses and is released on close (SelfAdCreative)
 *   · a creative that fails closes the sheet at once — it never shows broken
 *
 * `reward` changes the words and the events only. It NEVER gates anything:
 * the save it accompanies has already started, and "Continue" is enabled from
 * the first frame. `reward_video_complete` is sent only when the video really
 * ended — never on close or skip.
 */
export function SelfInterstitial({
  ad,
  placement,
  page,
  reward = false,
  rewardEvents = reward,
  rewardText,
  onRewardComplete,
  slot,
  swipeNext = false,
  onWatched,
  onInterrupted,
  segment,
  onClose,
}: {
  /** 2026-11-27: the ad reached its skip point (or its end) — it has been watched */
  onWatched?: () => void;
  /** 2026-11-27: its media failed or stalled mid-play — the network took it away */
  onInterrupted?: () => void;
  /**
   * 2026-12-01 (owner: "make the reward ad at Download complete show two different videos 15 s each — the first plays and
   * ends, the second 15 s ad starts at once"): this ad is one SEGMENT of a sequence. It plays to its own end or to
   * `seconds`, whichever comes first (it never loops), then `onEnd` is called exactly once — the caller swaps in the next
   * ad, or closes after the last.
   */
  segment?: { seconds: number; onEnd: () => void; index: number; total: number };
  /**
   * The History viewer's ad (owner, 2026-10-15: "users should be able to next it by swiping
   * or tapping at the left or right but during the count down nothing swipe or next should
   * work"). Once the countdown ends, a tap on either side or a swipe (left, right or up)
   * moves on to the next media, as the media itself does. Before that, neither does
   * anything. The middle stays the ad's own (pause, details).
   */
  swipeNext?: boolean;
  /** the canonical moment slot it occupies (lib/ads-platform/slot-registry.ts) */
  slot?: string;
  ad: EligibleAd;
  placement: string;
  page: string;
  reward?: boolean;
  /** 2026-12-10: which view events this ad's own campaign accepts (reward_video_* or interstitial_view); defaults to `reward` */
  rewardEvents?: boolean;
  /** 0203: a download reward gate's own line, in place of the AI save's */
  rewardText?: string;
  /** 0203: the reward video was watched to the end */
  onRewardComplete?: () => void;
  onClose: () => void;
}) {
  const closeBtn = useRef<HTMLButtonElement | null>(null);
  const view = useRef<AdView | null>(null);
  const [ended, setEnded] = useState(false);
  // seconds until it may be skipped: the default at once, the admin's value when the (cached) config answers
  // a REWARD video is never gated (it accompanies a save that has already started) — no countdown for it
  // 🔴 nor the History viewer's ad (owner, 2026-11-30: "the history shouldn't have a timer, it should be able to be
  // swiped away … non should be a timer") — the timer belongs to the download moments only
  const untimed = reward || swipeNext;
  /*
    🔴 THE DOWNLOAD-COMPLETE PAIR COUNTS DOWN 30 s (owner, 2026-12-02: "the count down should be 30 seconds … first one plays in
    the first 15 seconds and the second one starts the next 15 seconds"). One countdown across the whole sequence — every
    segment's length added up — so Skip appears only after the second ad, never after the first. Fixed at open: the admin's
    single-ad delay does not shorten it.
  */
  const [sequenceSeconds] = useState(() => (segment ? segment.seconds * segment.total : 0));
  const [left, setLeft] = useState<number>(untimed ? 0 : sequenceSeconds || DEFAULT_VAST_INTERSTITIAL.skipAfterSeconds);
  // the whole countdown, so the ring can show the part still to wait (it drains from full to empty)
  const [total, setTotal] = useState<number>(left);
  /*
    The History ad's second page (owner, 2026-11-30): the first right tap shows the advertiser's card — the og:image of
    the page it links to, its title, description and Visit — full screen; the second right tap moves on.
  */
  const [card, setCard] = useState(false);
  /*
    🔴 THE LAST AD OF A SEQUENCE IS NEVER CLOSED FOR THE MEMBER (owner, 2026-12-03: "when the second 2/2 reward ad countdown
    reaches 30 seconds the ad shouldn't close while the video isn't completed … users should manually close the second ad;
    when the ad video finishes and it isn't closed it should show the ad description and og or logo, like the History ad's
    second tap"). The first ad still hands over at its 15 s. The last plays to its REAL end (no 15 s cut), the countdown
    only reveals the X, and at the end the advertiser's card shows until the member closes it.
  */
  const lastSegment = !!segment && segment.index >= segment.total - 1;
  const og = useAdOg(ad, swipeNext || lastSegment);
  const canSkip = left <= 0;
  const canSkipRef = useRef(canSkip);
  canSkipRef.current = canSkip;
  const dialog = useRef<HTMLDivElement | null>(null);
  const swipeFrom = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (untimed || sequenceSeconds) return;
    let alive = true;
    const opened = Date.now();
    void loadAdsConfig()
      .then((d) => {
        const c = d as { vastInterstitial?: unknown; interstitialSkipSeconds?: unknown };
        // the one admin setting for every full-screen ad ("Interstitial skip delay"), else the VAST value
        return typeof c.interstitialSkipSeconds === "number" ? c.interstitialSkipSeconds : normalizeVastInterstitial(c.vastInterstitial).skipAfterSeconds;
      })
      .catch(() => DEFAULT_VAST_INTERSTITIAL.skipAfterSeconds)
      .then((secs) => {
        if (!alive) return;
        setTotal(Math.max(1, Math.ceil(secs)));
        setLeft(Math.max(0, Math.ceil(secs - (Date.now() - opened) / 1000)));
      });
    return () => {
      alive = false;
    };
  }, [untimed, sequenceSeconds]);
  /*
    🔴 A PAUSED AD STOPS ITS TIMER (owner, 2026-11-27: "if a video ad is paused the timer should stop counting, so users
    don't pause the ad all through the timer"). `held` is true while the ad's video is paused (the ad's own pause
    control, or the browser pausing it) or while the app is in the background; the countdown does not tick while held.
    Media events do not bubble, so they are caught on the way down (capture) at the dialog — whatever renders the video.
  */
  const [held, setHeld] = useState(false);
  const onInterruptedRef = useRef(onInterrupted);
  onInterruptedRef.current = onInterrupted;
  // the segment: its end fires once, from the video's real end or from its `seconds` — whichever is first
  const segmentRef = useRef(segment);
  segmentRef.current = segment;
  const segmentFired = useRef(false);
  // the next ad of a sequence arrives in the SAME dialog (the skip countdown carries on): its end may fire again, its play starts anew
  useEffect(() => {
    segmentFired.current = false;
    setEnded(false);
  }, [ad.cr]);
  const endSegment = () => {
    const s = segmentRef.current;
    if (!s || segmentFired.current) return;
    segmentFired.current = true;
    s.onEnd();
  };
  useEffect(() => {
    const root = dialog.current;
    if (!root) return;
    // buffering for STALL_ABORT_MS while meant to be playing = the stream is gone (same rule as the network player).
    // Event-driven — armed on `waiting`, cleared on `playing` — never a polling interval (the ad platform's rule).
    let stall: number | undefined;
    const clearStall = () => {
      window.clearTimeout(stall);
      stall = undefined;
    };
    const isVideo = (t: EventTarget | null): t is HTMLVideoElement => t instanceof HTMLVideoElement;
    // 0334: a slideshow announces its stop and resume on its root (slideshow-media.tsx) — it holds the countdown like a video
    const isClock = (t: EventTarget | null): boolean => isVideo(t) || (t instanceof HTMLElement && t.hasAttribute("data-ad-clock"));
    const onPause = (e: Event) => {
      if (isClock(e.target) && !(isVideo(e.target) && e.target.ended)) {
        clearStall();
        setHeld(true);
      }
    };
    const onPlaying = (e: Event) => {
      if (!isClock(e.target)) return;
      clearStall();
      setHeld(document.visibilityState === "hidden");
    };
    const onWaiting = (e: Event) => {
      if (!isVideo(e.target) || stall !== undefined || document.visibilityState === "hidden") return;
      stall = window.setTimeout(() => onInterruptedRef.current?.(), STALL_ABORT_MS);
    };
    // a video or image that cannot load — the network took the ad away
    const onError = (e: Event) => {
      // an image only counts when it IS the ad — a video ad's poster failing is not the ad failing
      if (isVideo(e.target) || (e.target instanceof HTMLImageElement && !root.querySelector("video"))) onInterruptedRef.current?.();
    };
    const onVis = () => {
      // the background is not the network failing: the stall watch waits, the timer holds
      if (document.visibilityState === "hidden") clearStall();
      setHeld(document.visibilityState === "hidden" || !!root.querySelector("video")?.paused || !!root.querySelector("[data-ad-clock][data-paused]"));
    };
    // a segment is cut at its own length (media events do not bubble — caught on the way down, like the rest)
    const onTime = (e: Event) => {
      const s = segmentRef.current;
      // the LAST ad of a sequence is never cut: it plays to its real end (owner, 2026-12-03)
      if (s && s.index < s.total - 1 && isVideo(e.target) && e.target.currentTime >= s.seconds) endSegment();
    };
    root.addEventListener("timeupdate", onTime, true);
    root.addEventListener("pause", onPause, true);
    root.addEventListener("playing", onPlaying, true);
    root.addEventListener("waiting", onWaiting, true);
    root.addEventListener("error", onError, true);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      root.removeEventListener("timeupdate", onTime, true);
      root.removeEventListener("pause", onPause, true);
      root.removeEventListener("playing", onPlaying, true);
      root.removeEventListener("waiting", onWaiting, true);
      root.removeEventListener("error", onError, true);
      document.removeEventListener("visibilitychange", onVis);
      clearStall();
    };
  }, []);

  /*
    🔴 THE SECOND AD COUNTS ONLY ONCE IT PLAYS (owner, 2026-12-10: "second video ad should start counting when the video showed and
    starting playing"). When the pair hands over, the countdown holds until the second video (or slideshow) sends `playing` — the
    seconds it spends loading are not counted.
  */
  const moving = ad.mediaType !== "image" && ad.mediaType !== "link";
  const segIndex = segment?.index ?? 0;
  useEffect(() => {
    if (segIndex > 0 && moving) setHeld(true);
  }, [ad.cr, segIndex, moving]);

  useEffect(() => {
    if (left <= 0 || held) return;
    const t = window.setTimeout(() => setLeft((n) => n - 1), TICK_MS);
    return () => window.clearTimeout(t);
  }, [left, held]);
  // reaching the skip point is watching it (2026-11-27 — the preparing-stage ad's download is then safe)
  const watchedSent = useRef(false);
  useEffect(() => {
    if (left > 0 || watchedSent.current || reward) return;
    watchedSent.current = true;
    onWatched?.();
  }, [left, reward, onWatched]);
  useEffect(() => {
    if (canSkip) closeBtn.current?.focus();
  }, [canSkip]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // the dialog takes focus first; the close button gets it once it can be used
    dialog.current?.focus();
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && canSkipRef.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      html.style.overflow = prev;
      before?.focus?.();
    };
  }, [onClose]);

  /*
    🔴 THE X OPENS THE MONETAG DIRECT LINK, THEN CLOSES (owner, 2026-10-23: "the X button to close that should open
    the Monetag direct link still doesn't work"). A paid campaign takes the Download complete moment from the
    network panel (momentClaimed), and this full-screen ad's X only closed — the link was wired on the network
    panel alone. Same "Ad close button" spot and the same admin switch; no link set up → it just closes.
  */
  const closeViaLink = useCloseViaDirectLink(adCloseSpot(reward), onClose);
  // the Pro price, the same read every upgrade card uses (GET /api/pricing, once per page) — never the Business price; with no
  // price readable the button shows no price rather than a made-up one
  const offer = useProOffer(!swipeNext);
  // who is looking: a GUEST taps Pro and gets the sign-up sheet at once; a member goes straight to checkout
  const { user, enabled: authEnabled } = useUser();
  const router = useRouter();
  const [signUp, setSignUp] = useState(false);
  /*
    🔴 "CREATE YOUR AD" WAITS FOR THE COUNTDOWN (owner, 2026-12-14: "tapping Create your ad should open create ad after the ad finishes
    counting"). A tap during the countdown is remembered — the ad plays on, the button shows it is queued — and the wizard opens the
    moment the countdown ends (the watched event has fired by then). A second tap takes it back. Once it may be skipped, it opens at once.
  */
  const [createQueued, setCreateQueued] = useState(false);
  const createOpened = useRef(false);
  useEffect(() => {
    if (!createQueued || !canSkip || createOpened.current) return;
    createOpened.current = true;
    onClose();
    router.push("/advertise/create");
  }, [createQueued, canSkip, onClose, router]);

  if (typeof document === "undefined") return null;

  // History viewer: a swipe moves on at any moment — there is no countdown for it (2026-11-30)
  const onPointerDown = (e: ReactPointerEvent) => {
    swipeFrom.current = swipeNext ? { x: e.clientX, y: e.clientY } : null;
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (!from) return;
    const dx = e.clientX - from.x;
    const dy = e.clientY - from.y;
    if (Math.abs(dx) >= SWIPE_PX || dy <= -SWIPE_PX) onClose();
  };
  // the first right tap: the advertiser's card, the ad's video paused under it
  const openCard = () => {
    dialog.current?.querySelector("video")?.pause();
    setCard(true);
  };

  // the one place a reward completes — only on the video's real end, never on close or skip
  const handleEnded = () => {
    if (rewardEvents && view.current) trackAdEvent(view.current, "reward_video_complete");
    if (reward) onRewardComplete?.();
    // played to the end — watched, whatever the countdown said
    if (!watchedSent.current) {
      watchedSent.current = true;
      onWatched?.();
    }
    setEnded(true);
    // a segment hands over at its end (the next ad starts at once). The LAST one stays: its card shows, the member closes it.
    if (!lastSegment) endSegment();
  };

  /*
    🔴 "SKIP FOREVER WITH PRO", OPPOSITE THE SKIP CONTROL (owner, 2026-12-01: "put an upgrade to Pro button below the skip button that
    says skip for forever with Pro and the price"). Shown on every full-screen ad except the History viewer's swipe ad. A tap
    counts as WATCHED (a preparing download is safe — upgrading is not leaving the ad early) and closes the ad, then goes to
    checkout.
    🔴 2026-12-14 REDESIGN (owner's mock-up): a compact dark glass button — a gold crown tile and "Skip with Pro", nothing more.
    The long pill with the price and the sale badge crowded the top. The real Pro price (never a made-up one) is still read and
    given to screen readers, so "Skip forever with Pro" keeps its meaning and its price for anyone who hears it.
    🔴 2026-12-15 (owner): the words are "No ads with Pro ($price/m)" — the real price, "/mo" shortened to "/m", one line, a
    smaller crown and tighter padding so it never crowds the top row on a small phone. No price read yet = the words alone.
  */
  const proPrice = offer ? `${offer.price}${offer.period === "/mo" ? "/m" : offer.period}` : null;
  const proText = proPrice ? `No ads with Pro (${proPrice})` : "No ads with Pro";
  const proLabel = offer ? `No ads with Pro, ${offer.price}${offer.period}` : "No ads with Pro";
  const proButton = swipeNext ? null : (
    <button
      type="button"
      data-track="ad_skip_forever_pro"
      aria-label={proLabel}
      onClick={() => {
        // a guest signs up first (the sheet opens at once, above the ad — and the ad waits); a member goes straight to checkout.
        // Either way upgrading is not leaving the ad early: a preparing download is safe.
        if (authEnabled && !user) {
          dialog.current?.querySelector("video")?.pause();
          setSignUp(true);
          return;
        }
        onWatched?.();
        onClose();
        router.push("/account/upgrade");
      }}
      className="inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-[14px] bg-neutral-950/55 pl-1.5 pr-3 max-[359px]:pl-3 text-[13px] font-semibold tracking-[-0.01em] text-white ring-1 ring-inset ring-white/20 backdrop-blur-md transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:active:scale-100"
    >
      {/* under 360 px wide the crown steps aside so the price is never cut */}
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] max-[359px]:hidden bg-gradient-to-br from-amber-300 to-orange-500" aria-hidden>
        <Crown className="h-3.5 w-3.5 fill-amber-950 text-amber-950" />
      </span>
      <span aria-hidden className="truncate">{proText}</span>
    </button>
  );

  /*
    The skip countdown, then the close button — the same control in both layouts.
    🔴 2026-12-14 REDESIGN (owner's mock-up): the "Skip in N" pill is a 44 px countdown RING — the seconds left in the middle, the
    ring draining as they run out (it holds with the countdown while the ad is paused). The X that replaces it is the same circle.
  */
  const skipControl = (dark: boolean) =>
    canSkip ? (
      <button
        ref={closeBtn}
        type="button"
        onClick={closeViaLink}
        data-ad-spot={adCloseSpot(reward)}
        aria-label={reward ? "Close the sponsored video" : "Close the ad"}
        className={cn(
          "inline-flex h-11 w-11 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
          dark ? "bg-neutral-950/55 text-white ring-1 ring-inset ring-white/20 backdrop-blur-md hover:bg-neutral-950/70" : "bg-muted text-foreground hover:bg-muted/70",
        )}
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    ) : (
      <span
        role="status"
        aria-live="polite"
        aria-label={`Skip in ${left} seconds`}
        data-skip-ring=""
        className={cn(
          "relative inline-flex h-11 w-11 items-center justify-center rounded-full text-[14px] font-bold tabular-nums",
          dark ? "bg-neutral-950/55 text-white backdrop-blur-md" : "bg-muted text-foreground",
        )}
      >
        <svg viewBox="0 0 44 44" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="22" cy="22" r={RING_R} fill="none" strokeWidth="3" className={dark ? "stroke-white/20" : "stroke-foreground/15"} />
          <circle
            cx="22"
            cy="22"
            r={RING_R}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - Math.min(1, left / Math.max(1, total)))}
            className={cn("transition-[stroke-dashoffset] ease-linear motion-reduce:transition-none", dark ? "stroke-white" : "stroke-foreground")}
            style={{ transitionDuration: `${TICK_MS}ms` }}
          />
        </svg>
        <span className="relative" aria-hidden>
          {left}
        </span>
      </span>
    );

  /*
    🔴 "CREATE YOUR AD", UNDER THE SKIP CONTROL (owner's mock-up, 2026-12-14): a round white "+" with a small label — the viewer
    can become an advertiser from the ad itself. Not on the History viewer's swipe ad (its sides are tap zones). It never cuts the
    countdown short: tapped early, it is queued and opens when the countdown ends (createQueued, above). The tap also holds back
    the "People who recently saved" prompt (owner, 2026-12-14) — the member is going to create an ad, not to add friends.
  */
  const createAd = swipeNext ? null : (
    <button
      type="button"
      data-track="ad_create_your_ad"
      aria-pressed={canSkip ? undefined : createQueued}
      aria-label={canSkip ? "Create your ad" : createQueued ? `Create your ad opens in ${left} seconds — tap to cancel` : "Create your ad, after this ad"}
      onClick={() => {
        if (createQueued && !canSkip) {
          releaseDownloadingNow();
          setCreateQueued(false);
          return;
        }
        holdDownloadingNow();
        setCreateQueued(true);
      }}
      className="flex flex-col items-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      <span
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-full shadow-[0_4px_14px_rgba(0,0,0,0.25)] transition active:scale-95 motion-reduce:active:scale-100",
          createQueued ? "bg-indigo-600 text-white" : "bg-white text-indigo-600",
        )}
        aria-hidden
      >
        {createQueued ? <Check className="h-5 w-5" strokeWidth={2.6} /> : <Plus className="h-5 w-5" strokeWidth={2.6} />}
      </span>
      <span className="whitespace-nowrap text-[11px] font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.6)]" aria-hidden>
        {createQueued ? "Opens after ad" : "Create your ad"}
      </span>
    </button>
  );
  // the right column: the countdown ring (then the X), "Create your ad" under it
  const topRightColumn = (
    <div className="flex w-[84px] flex-col items-center gap-3.5">
      {skipControl(true)}
      {createAd}
    </div>
  );

  /*
    🔴 FULL SCREEN, image or video (owner, 2026-10-14: "full screen ad like Snapchat and TikTok on
    download complete, batch and HD — image too should be full screen, except the one on a card").
    The same dialog — skip countdown, Escape, focus and scroll lock above — around the shared
    full-screen layout. The half-height sheet images used to get is gone.
  */
  /*
    🔴 ABOVE EVERY VIEWER IT CAN FOLLOW (owner, 2026-11-06, screen recording: a wallpaper download's ad "just plays the
    video under the wallpaper", seen only once the Ready card and the viewer were closed). At z-[96] it sat UNDER the
    wallpaper viewer (z-[100]), its explore sheet (110), the Ready card (115), the gallery (120) and the reward gate
    (130). z-[135] clears them all; its own detail sheet (ad-detail-sheet.tsx, z-[140]) still opens above it.
  */
  return createPortal(
    <div
      className="fixed inset-0 z-[135] bg-black animate-in fade-in duration-200 motion-reduce:animate-none"
      role="dialog"
      aria-modal="true"
      data-paid-ad=""
      data-ad-slot={slot}
      data-ad-provider="frenzsave"
      aria-label={reward ? `Sponsored video from ${ad.sponsor}` : `Advertisement from ${ad.sponsor}`}
      ref={dialog}
      tabIndex={-1}
      onPointerDown={swipeNext ? onPointerDown : undefined}
      onPointerUp={swipeNext ? onPointerUp : undefined}
      onPointerCancel={swipeNext ? () => (swipeFrom.current = null) : undefined}
      style={swipeNext ? { touchAction: "none" } : undefined}
    >
      <FullscreenAd
        /*
          🔴 THE PAIR SHARES ONE <video> (owner, 2026-12-10: "the second video on Download complete starts muted but the first starts
          with sound"). An iPhone lets an element play WITH sound only when it was started close to a tap: the first ad has the
          Download tap, a fresh element for the second has none, so it was held muted. Both ads of a pair now play in the SAME
          element (its src is swapped), which keeps the sound it was allowed — the way every iOS video-ad player chains its ads.
        */
        key={segment ? "pair" : ad.cr}
        ad={ad}
        placement={placement}
        page={page}
        loop={!reward && !segment}
        // the skip control at the right, "Skip forever with Pro" opposite it at the left (owner, 2026-12-01: it was blocking the ad)
        topRight={topRightColumn}
        topLeft={proButton}
        // the advertiser row sits over the caption, not at the top (2026-12-14 redesign) — the top holds the controls only
        sponsorInCaption={!swipeNext}
        // the download reward ad needs its sound: muted, it waits and asks for it back — or Pro (owner, 2026-12-02)
        soundGate={adMaySound(placement) && !swipeNext ? { pro: proButton } : undefined}
        steps={segment ? { index: segment.index, total: segment.total } : undefined}
        capSeconds={lastSegment ? undefined : segment?.seconds}
        note={
          reward
            ? rewardText
              ? ended
                ? "Unlocked. Thanks for watching."
                : rewardText
              : `Your video is saving. ${ended ? "Thanks for watching." : "A short message from our sponsor while it does."}`
            : undefined
        }
        footer={
          reward ? (
            <button
              type="button"
              onClick={onClose}
              className="mt-2.5 flex min-h-[2.75rem] w-full items-center justify-center rounded-full bg-white/15 text-[14px] font-semibold text-white ring-1 ring-inset ring-white/25 transition active:scale-[0.98] motion-reduce:active:scale-100"
            >
              Continue
            </button>
          ) : null
        }
        onView={(v) => {
          view.current = v;
          trackAdEvent(v, rewardEvents ? "reward_video_start" : "interstitial_view");
        }}
        onEnded={handleEnded}
        onFail={onClose}
      >
        {/* History viewer, no countdown: a left tap moves on; the first right tap opens the advertiser's card */}
        {swipeNext ? (
          <>
            <button type="button" aria-label="Next" onClick={onClose} data-ad-next="left" className="absolute inset-y-0 left-0 w-[30%]" />
            <button type="button" aria-label="About this ad" onClick={openCard} data-ad-next="right" className="absolute inset-y-0 right-0 w-[30%]" />
          </>
        ) : null}
      </FullscreenAd>
      {swipeNext && card ? <AdVisitCard ad={ad} og={og} onVisit={() => visitAd(ad, view.current)} onNext={onClose} /> : null}
      {/* the last ad of the pair played to its end and is still open: the advertiser card, closed only by its X (once the countdown allows) */}
      {lastSegment && ended ? <AdVisitCard ad={ad} og={og} onVisit={() => visitAd(ad, view.current)} topRight={skipControl(true)} /> : null}
      {/* the guest's sign-up sheet — above the ad (z-[135]); signing up (Google, X or the emailed code) returns to /account/upgrade,
          which opens checkout by itself. Closed without signing up, the ad plays on. */}
      {signUp ? (
        <GuestSignInPrompt
          zClass="z-[140]"
          next="/account/upgrade"
          title="Sign up to go Pro"
          body="Create a free account, then pay for Pro and skip ads forever."
          icon={<Crown className="h-6 w-6" />}
          onClose={() => {
            setSignUp(false);
            void dialog.current?.querySelector("video")?.play().catch(() => {});
          }}
        />
      ) : null}
    </div>,
    document.body,
  );
}
