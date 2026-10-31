"use client";

import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAdaptiveSource } from "@/features/media/use-adaptive-source";
import { fireWowFeedback, WowBurst } from "@/features/ui/wow-burst";
import { clampFeedRatio } from "@/lib/media/aspect";
import { muteInstant, unmuteWithFade } from "@/lib/media/audio-playback";
import { onSoundPreference, onSoundUnlocked, playWithPreferredSound, setUserMutedSound, soundOn, userMutedSound } from "@/lib/media/sound-preference";
import { getPlaybackPosition, savePlaybackPosition } from "@/lib/media/resume-positions";
import { cancelVideoPrefetch, prefetchVideo } from "@/lib/media/prefetch-video";
import { streamHlsUrl, streamIframeUrl } from "@/lib/media/stream";
import { registerAutoplay, reportVisibility, visibleScore } from "@/lib/media/feed-autoplay";
import { claimPlayback, isSuspended, recentlyScrolled, recordView, recordWatch, releasePlayback } from "@/lib/media/video-coordinator";
import { cn } from "@/lib/utils";
import { feedFrameStyle } from "@/features/media/feed-frame";

// A tap only counts if the pointer barely moved AND the page isn't mid-scroll.
const TAP_MOVE_TOLERANCE = 18;
// How long a second tap has to land to count as a double-tap — and, just as
// importantly, the FLOOR for how long the single-tap "open fullscreen" timer
// must wait before firing (see the tap-up handler below for why these must
// never be two different numbers). 300 → 350 (owner, 2026-08-18: "single post
// in feed opens on double tap") — kept matching use-tap-or-double-tap.ts's
// own identical widening, so every media surface still shares one window.
const DOUBLE_TAP_WINDOW_MS = 350;

/**
 * Inline feed video. Autoplays muted when scrolled into view (Reels feel) and
 * pauses when out of view.
 *
 * Interaction (same on every device): a deliberate tap/click, or the explicit
 * expand button, opens the fullscreen reel — heavily guarded so a tap on the
 * clip itself never fires on a graze, drag, hover, or the tail of a scroll.
 * Press-and-hold pauses while held (and never opens). A mute toggle is always
 * reachable. Cloudflare Stream items fall back to the Stream player.
 */
/**
 * The clip's true aspect ratio — see `lib/media/aspect.ts`'s 2026-08-17
 * reversal note (it no longer CLAMPS anything, despite the name; a `max-h`
 * safety net on the actual elements below is what limits tallness now).
 * Kept as a local alias, not renamed, purely to avoid rippling the change
 * through every call site in this file for a cosmetic reason.
 */
const clampRatio = clampFeedRatio;

export function FeedVideo({
  src,
  streamUid,
  streamReady,
  streamFailed,
  poster,
  className,
  postId,
  onExpand,
  onDoubleTapLike,
  width,
  height,
  children,
  priority = false,
  nextSrc,
  fit = "natural",
}: {
  /** "frame": full card width at the clip's own shape — never cropped, no blurred bars (feed-frame.ts). */
  fit?: "natural" | "frame";
  /**
   * The clip's natural pixel size, when the server knows it (`posts.media_width`
   * / `media_height`).
   *
   * 🔴 Supplying this is what makes the card the EXACT height of the video from
   * the first paint. Without it the box has to guess until `loadedmetadata`
   * fires — and that only happens once the card is near the viewport, so a
   * landscape clip spent its whole time off-screen, and a moment on-screen, in a
   * 3:4 box with black bars top and bottom. Optional, because older posts have
   * no stored dimensions; those still measure themselves as before.
   */
  width?: number | null;
  height?: number | null;
  src?: string | null;
  streamUid?: string | null;
  /** Stream encode confirmed COMPLETE — before that, prefer the MP4 (plays instantly). */
  streamReady?: boolean;
  /** A confirmed Stream encode failure (webhook) — skip HLS, go straight to MP4. */
  streamFailed?: boolean;
  poster?: string | null;
  className?: string;
  /** Post id — lets an actual watch record a (deduped) view. */
  postId?: string;
  onExpand?: () => void;
  /** Wow handler for the fullscreen double-tap-center gesture. */
  onDoubleTapLike?: () => void;
  /**
   * Overlay content (e.g. a views/duration badge) positioned relative to
   * THIS component's own box — not the caller's outer wrapper. 2026-08-17: a
   * badge rendered as a SIBLING in feed-post-card.tsx, absolutely positioned
   * against that outer wrapper, floated away from the actual clip once this
   * box could be narrower than its wrapper (the max-h cap centering a
   * tall/portrait video). Passing it in here instead means it's always
   * anchored to the real, possibly-narrower media box.
   */
  children?: React.ReactNode;
  /**
   * 🔴 True for the feed's first couple of cards (owner, 2026-08-18: "feed
   * and reels should never load the first two videos on landing, they
   * should load ahead"). `preload="metadata"` (the default below) only
   * fetches enough to know duration/dimensions — actual playback still
   * waits for the IntersectionObserver below to fire post-hydration before
   * buffering real content, which is exactly the "loads on landing instead
   * of ahead" gap for whichever clip is already on screen at first paint.
   * `preload="auto"` here lets the browser start buffering real bytes the
   * moment the HTML parses, independent of hydration or scroll position.
   */
  priority?: boolean;
  /**
   * The clip AFTER this one in the reel deck, warmed into the HTTP cache once
   * this one starts playing (owner: "every video watching on feed should
   * automatically download and clear the path for reels so when is clicked it
   * doesnt load a bit").
   *
   * Deliberately the NEXT clip and not this one: this one is already streaming
   * its own bytes, and a parallel fetch of a URL a media element is mid-stream
   * on can pull the same range twice. What is genuinely cold is the clip the
   * first swipe in Reels lands on — below the fold here, so on
   * `preload="metadata"`, which fetches headers and no content at all.
   */
  nextSrc?: string | null;
}) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pauseSignTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holding = useRef(false);
  const moved = useRef(false);
  const startPt = useRef<{ x: number; y: number } | null>(null);
  const downAt = useRef(0);
  const userPaused = useRef(false);
  // Double-tap-to-Wow (Instagram/TikTok style, matching FeedImage): a lone
  // tap opens fullscreen only after a short grace window with no follow-up
  // tap; two taps within that window like the post instead and never open
  // fullscreen — same pattern every other media surface already uses.
  const lastTapAt = useRef(0);
  const expandTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [burst, setBurst] = useState(0);
  const [muted, setMuted] = useState(true);
  const [, setShowPause] = useState(false);
  /*
    Whether the clip is paused RIGHT NOW, for the explicit play/pause control
    (owner, 2026-08-23: "Add a play button at the top of every video next to
    the sound button... The paused and play button should show so users can
    click on it to play, and users can click on it to pause").

    Deliberately separate from the `userPaused` ref beside it. That ref answers
    "did a person deliberately stop this?", which is what the autoplay
    observers consult before resuming; this answers "what does the button need
    to draw?", which also changes when the browser stalls, when another clip
    claims playback through the coordinator, or when a source swap interrupts.
    Driving the icon from the ref would leave it showing Pause over a video
    that is not moving. Seeded `true` because nothing plays before the first
    `onPlay` fires.
  */
  const [paused, setPaused] = useState(true);
  const [covered, setCovered] = useState(true);
  // Priority clips (the feed's first couple of cards) attach their source
  // immediately rather than waiting on the IntersectionObserver below to
  // fire post-hydration — the whole point of "load ahead" is not waiting on
  // anything scroll-related for content already on screen at first paint.
  const [shouldLoad, setShouldLoad] = useState(priority);
  // 🔴 Owner, 2026-08-17, with a screenshot: "the feed should never show this
  // question mark and a white line when loading delays or bad network,
  // rather is should show a blank and loading state". That glyph is the
  // BROWSER's own default broken-image icon — neither the poster overlay
  // `<img>` below nor the blurred backdrop had an `onError` handler, so a
  // failed/timed-out fetch on a bad connection fell through to the
  // browser's raw fallback instead of anything this app controls. Once
  // either fails, `posterBroken` hides BOTH (and drops the native
  // `<video poster>` attribute, which has no reliable error event of its
  // own to catch) — the wrapper's plain `bg-black` is the "blank" state,
  // no glyph, no icon, ever.
  const [posterBroken, setPosterBroken] = useState(false);
  // The card shows the video at its TRUE aspect ratio — nothing is ever
  // cropped or letterboxed. The `max-h-[85vh]`/`lg:max-h-[82vh]` safety net
  // below is the only ceiling on tallness.
  //
  // Seeded from the SERVER's stored dimensions when they exist, so the box is
  // the right shape before a single byte of video is fetched; measured from the
  // element on `loadedmetadata` otherwise. Same function on both paths, so the
  // two cannot disagree and resize the card for no reason.
  const [ratio, setRatio] = useState<number | null>(() => clampRatio(width, height));
  const inViewRef = useRef(false);
  const readyRef = useRef(false);

  // Adaptive playback: a Cloudflare Stream video plays HLS/ABR through our own
  // <video>; anything else plays the plain MP4. A freshly uploaded video whose
  // Stream encode hasn't been CONFIRMED ready plays the MP4 (instant) instead of
  // hanging on a not-yet-existing manifest — the HLS ladder takes over on later
  // views once the webhook flips stream_ready. Fall back to the Stream iframe
  // only when there's a uid but neither an HLS URL (no customer code) nor an MP4.
  const hlsUrl = streamUid && !streamFailed && (streamReady !== false || !src) ? streamHlsUrl(streamUid) : null;
  const hasNative = !!src || !!hlsUrl;
  const iframeMode = !hasNative && !!streamUid;

  const playIfReady = useCallback(() => {
    const v = video.current;
    // owner, 2026-10-23: with sound unless the member muted (lib/media/sound-preference.ts)
    if (v && inViewRef.current && readyRef.current && !userPaused.current && !isSuspended()) void playWithPreferredSound(v);
  }, []);
  // follow the ONE sound choice: a mute/unmute on any video, or the first tap after the browser refused sound
  useEffect(() => {
    // the element is read when the event fires (it can mount after this effect)
    const offPref = onSoundPreference((m) => {
      const v = video.current;
      if (!v) return;
      if (m) muteInstant(v);
      else if (inViewRef.current && !v.paused) soundOn(v);
      setMuted(v.muted);
    });
    const offUnlock = onSoundUnlocked(() => {
      const v = video.current;
      if (v && inViewRef.current && !v.paused && !userMutedSound()) soundOn(v);
    });
    return () => {
      offPref();
      offUnlock();
    };
  }, []);
  /*
    `nextSrc` through a ref, NOT through the autoplay observer's dependency
    array. That effect's cleanup calls `savePlaybackPosition` /
    `recordWatch` / `releasePlayback`, so re-running it mid-play would
    checkpoint and release a clip that never actually stopped — a re-render
    that only changed which URL to warm would register as a playback event.
    The ref keeps the observer's identity tied to the things that genuinely
    change its behaviour.
  */
  const nextSrcRef = useRef(nextSrc);
  nextSrcRef.current = nextSrc;

  const onSrcReady = useCallback(() => {
    readyRef.current = true;
    playIfReady();
  }, [playIfReady]);
  // Only wire the source when the clip is near the viewport (releases decoders +
  // avoids buffering every feed video at once — battery/data), and re-attach as it
  // scrolls back. `preload="metadata"` on the element keeps the MP4 path light too.
  useAdaptiveSource(video, { hlsUrl, src, poster, active: shouldLoad, onReady: onSrcReady, postId: postId ?? undefined });

  /*
    🔴 SPLIT FROM THE AUTOPLAY OBSERVER (owner: "the next post must always
    load ahead... thumbnail and video first 15 to 30secs should loads ahead
    before the page is opened"). This used to be ONE observer at 200px —
    barely a quarter-screen of lead time — driving BOTH `shouldLoad` (when
    to start buffering) AND the 40%-visible autoplay trigger. Simply
    widening that single observer's rootMargin would have widened autoplay
    too: intersectionRatio is computed against the EXPANDED root once
    rootMargin grows, so "40% visible" would fire while the clip was still
    hundreds of px offscreen. A separate, wide-margin observer that ONLY
    sets `shouldLoad` — matching FeedImage's own 1200px prefetch margin —
    gives real lead time to source-attach/buffer without touching when a
    clip actually starts playing, which stays exactly as precise as before.
  */
  useEffect(() => {
    if (iframeMode) return;
    const el = wrap.current;
    if (!el) return;
    const obs = new IntersectionObserver(([entry]) => setShouldLoad(!!entry?.isIntersecting), { rootMargin: "1200px 0px" });
    obs.observe(el);
    /*
      🔴 THE NEXT CLIP BUFFERS BEFORE IT IS REACHED (owner, 2026-10-22: "medias doesn't load instantly
      on scroll"). An attached source on `preload="metadata"` fetches headers only, so a clip started
      buffering the moment it won the autoplay turn — visibly late. Within one screen of the viewport
      it switches to "auto" (and stays there): the clip a scroll lands on already has its opening
      seconds. Bounded to one screen ahead, so it is the next clip or two, not the whole feed.
    */
    const near = new IntersectionObserver(
      ([entry]) => {
        const v = video.current;
        if (entry?.isIntersecting && v && v.preload !== "auto") v.preload = "auto";
      },
      { rootMargin: "100% 0px" },
    );
    near.observe(el);
    return () => {
      obs.disconnect();
      near.disconnect();
    };
  }, [iframeMode]);

  /*
    🔴 AUTOPLAY IS ONE ELECTION ACROSS THE FEED (owner, 2026-10-22: "the video being scrolled to should
    auto play instantly and never needs the play button"). This clip reports how much of it is on
    screen on every change (no rootMargin — the real screen), and lib/media/feed-autoplay.ts plays the
    most visible clip and pauses the one before. It replaces a per-clip 40% observer on a root
    stretched 200 px past the screen, which let a clip below the fold steal the turn and, reporting
    only threshold crossings, left the watched clip paused after a small scroll back.
  */
  useEffect(() => {
    if (iframeMode) return;
    const el = wrap.current;
    const v = video.current;
    if (!el || !v) return;
    const unregister = registerAutoplay({
      el,
      play: () => {
        const was = inViewRef.current;
        inViewRef.current = true;
        playIfReady();
        /*
          "Clear the path for reels" — this clip is now the one playing, so it is the one a tap opens,
          and it streams its own bytes already. The clip the first SWIPE lands on is the cold one, so
          warm its opening megabytes here. Bounded, deduped and gated on Data Saver / slow radios
          inside `prefetchVideo`.
        */
        if (!was) prefetchVideo(nextSrcRef.current);
      },
      pause: () => {
        // losing the turn resets a manual pause, so the clip plays fresh when it wins again
        inViewRef.current = false;
        v.pause();
        userPaused.current = false;
        setShowPause(false);
      },
    });
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry) reportVisibility(el, entry.isIntersecting ? visibleScore(entry, window.innerHeight) : 0);
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      unregister();
      // Scrolled away (or unmounted) before the warm finished — drop it rather
      // than let a fast scroll leave a trail of fetches racing the clip the
      // viewer actually stopped on.
      cancelVideoPrefetch(nextSrcRef.current);
      // Unmount mid-play (tab pane swap) → remember the position so the same
      // post resumes seamlessly when its card mounts again.
      savePlaybackPosition(postId, v.currentTime, v.duration);
      if (postId && Number.isFinite(v.duration) && v.duration > 0) {
        recordWatch(postId, v.currentTime * 1000, v.duration * 1000, "feed");
      }
      releasePlayback(v);
    };
  }, [iframeMode, playIfReady, postId]);

  /*
    🔴 The Stream-iframe fallback (no HLS customer code configured, so there's
    no `<video>` for the coordinator to reach) used to render with
    `autoplay=true` UNCONDITIONALLY the moment it mounted — no IntersectionObserver
    at all, so it kept playing regardless of scroll position, and had no way to
    stop for another claim. On any feed with several Stream-backed posts and no
    customer code, that meant every one of them autoplaying at once, permanently
    — the exact "multiple videos playing simultaneously" bug, just with no
    `<video>` element making it visible to `document.querySelectorAll("video")`.

    Same 40%-visible threshold as the native path, and the same coordinator
    claim via a lightweight handle whose `pause()` just drops `iframeInView` —
    changing the iframe's `src` (dropping `autoplay=true`) is the only way to
    actually stop a cross-origin player.
  */
  const [iframeInView, setIframeInView] = useState(false);
  useEffect(() => {
    if (!iframeMode) return;
    const el = wrap.current;
    if (!el) return;
    const handle = { pause: () => setIframeInView(false) };
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.4 && !isSuspended()) {
          claimPlayback(handle);
          setIframeInView(true);
        } else {
          releasePlayback(handle);
          setIframeInView(false);
        }
      },
      { threshold: [0, 0.4, 1], rootMargin: "200px 0px" },
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      releasePlayback(handle);
    };
  }, [iframeMode]);

  // Clear pending timers on unmount (no leaks during long scroll sessions).
  useEffect(
    () => () => {
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (pauseSignTimer.current) clearTimeout(pauseSignTimer.current);
      if (expandTimer.current) clearTimeout(expandTimer.current);
    },
    [],
  );

  const toggleMute = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    const v = video.current;
    if (!v) return;
    // Unmuting is the ONLY point we take audio focus, and only on this explicit
    // tap — with a gentle fade-in. Muting restores external audio instantly.
    if (v.muted) unmuteWithFade(v);
    else muteInstant(v);
    setMuted(v.muted);
    // remembered, and every other video follows (owner, 2026-10-23: muted only when muted manually)
    setUserMutedSound(v.muted);
  }, []);

  const resumePlay = () => {
    const v = video.current;
    if (!v) return;
    userPaused.current = false;
    setShowPause(false);
    void v.play().catch(() => {});
  };

  /**
   * The explicit play/pause button's handler.
   *
   * 🔴 Sets `userPaused` as well as calling pause(), which is what makes the
   * pause STICK. Without it the in-view IntersectionObserver's next tick — or
   * any `playIfReady` call from a source becoming ready — would immediately
   * resume the clip, so the button would appear to do nothing on a video
   * sitting in the middle of the viewport. Pressing play clears the flag the
   * same way `resumePlay` does, so autoplay-on-scroll behaves normally again
   * afterwards.
   *
   * `stopPropagation` because this button sits inside the media box: without
   * it the tap would also reach the card's own handlers.
   */
  const togglePlay = useCallback((e?: React.MouseEvent) => {
    e?.stopPropagation();
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      userPaused.current = false;
      setShowPause(false);
      void v.play().catch(() => {});
    } else {
      userPaused.current = true;
      v.pause();
    }
  }, []);

  // ── Feed video gesture model ─────────────────────────────────────────────
  //   • single tap   → open the full-screen reels (after a short grace
  //                    window with no follow-up tap — see endHold)
  //   • double tap   → Wow the post (heart burst), stays inline
  //   • press-hold   → pause (while held); release resumes
  // Guarded so a graze, drag, hover, or scroll-tail never triggers any of them.
  const onControl = (e: React.SyntheticEvent) => !!(e.target as HTMLElement).closest?.("button, a, [data-control]");
  /*
    🔴 A CONTROL NEVER OPENS REELS (owner, 2026-10-22: "Play and sound button in feed should never open
    the feed in reels … Feed should only open in reels when the video elements not the background").
    A press on the play/sound cluster — or the padded zone around it, where a finger that just missed a
    button lands — is the control's alone, and it also cancels an "open" still waiting out the
    double-tap window from an earlier tap on the picture.
  */
  const cancelPendingOpen = () => {
    if (expandTimer.current) clearTimeout(expandTimer.current);
    expandTimer.current = null;
    lastTapAt.current = 0;
    if (holdTimer.current) clearTimeout(holdTimer.current);
    startPt.current = null;
  };
  // Only the picture itself opens anything — never the blurred backdrop beside a narrower clip.
  const onPicture = (e: React.PointerEvent) => {
    const r = video.current?.getBoundingClientRect();
    return !r || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (!onPicture(e)) {
      cancelPendingOpen();
      return;
    }
    holding.current = false;
    moved.current = false;
    startPt.current = { x: e.clientX, y: e.clientY };
    downAt.current = Date.now();
    holdTimer.current = setTimeout(() => {
      if (moved.current) return;
      holding.current = true; // press-and-hold → pause
      const v = video.current;
      if (v) {
        userPaused.current = true;
        v.pause();
        setShowPause(true);
      }
    }, 300);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!startPt.current || moved.current) return;
    const dx = Math.abs(e.clientX - startPt.current.x);
    const dy = Math.abs(e.clientY - startPt.current.y);
    if (dx > TAP_MOVE_TOLERANCE || dy > TAP_MOVE_TOLERANCE) {
      moved.current = true;
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (holding.current) {
        holding.current = false;
        resumePlay();
      }
    }
  };
  const endHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    const started = startPt.current !== null;
    const dur = Date.now() - downAt.current;
    startPt.current = null;
    if (holding.current) {
      holding.current = false; // was a press-hold pause → resume
      resumePlay();
      return;
    }
    if (!(started && !moved.current && dur >= 40 && dur < 300 && !recentlyScrolled(500))) return;

    const now = Date.now();
    if (now - lastTapAt.current < DOUBLE_TAP_WINDOW_MS) {
      // Second tap arrived in time → Wow, not fullscreen.
      lastTapAt.current = 0;
      if (expandTimer.current) clearTimeout(expandTimer.current);
      fireWowFeedback();
      setBurst((b) => b + 1);
      onDoubleTapLike?.();
      return;
    }
    // Hold the open-fullscreen action briefly in case a second tap follows.
    // 🔴 MUST be >= DOUBLE_TAP_WINDOW_MS, not shorter (owner: "video double
    // tap sometimes open the video"). This used to fire at 280ms while the
    // double-tap window above was 300ms — a genuine but slightly slow second
    // tap landing between 280-300ms after the first arrived AFTER expand had
    // already fired, opening fullscreen instead of registering as Wow. Using
    // the SAME constant for both closes that 20ms race entirely: expand can
    // never fire before the double-tap check has had its full window.
    lastTapAt.current = now;
    if (expandTimer.current) clearTimeout(expandTimer.current);
    expandTimer.current = setTimeout(() => onExpand?.(), DOUBLE_TAP_WINDOW_MS);
  };
  const onPointerLeaveCancel = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    if (holding.current) {
      holding.current = false;
      resumePlay();
    }
    startPt.current = null;
  };

  if (iframeMode) {
    return (
      <div ref={wrap} className={cn("relative overflow-hidden bg-black", className)}>
        {iframeInView ? (
          <iframe
            src={`${streamIframeUrl(streamUid!)}?autoplay=true&muted=true&loop=true`}
            title="Video"
            loading="lazy"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowFullScreen
            className="pointer-events-none h-full w-full border-0"
          />
        ) : poster && !posterBroken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster} alt="" aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-contain" onError={() => setPosterBroken(true)} />
        ) : null}
        <button type="button" onClick={() => onExpand?.()} aria-label="Watch" className="absolute inset-0" />
        {children}
      </div>
    );
  }

  if (!hasNative) return null;

  return (
    <div
      ref={wrap}
      /*
        🔴 THE FRAME TAKES THE TOUCH, NEVER THE <video> (owner 2026-10-12: "when I hover on a
        media … it shrinks the media inside the container" — iOS's own long-press LIFT of a
        media element, which shrinks just the video inside its box while our overlays stay).
        iOS only lifts images, videos, links and selected text: with the video
        `pointer-events-none`, a finger lands on this plain box and there is nothing to lift.
        Actions live on the post's options button. Same handlers as before, one level up.
      */
      role="button"
      tabIndex={0}
      aria-label="Open video"
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        onExpand?.();
      }}
      // the play/pause and mute buttons sit inside this frame — a press on THEM is theirs alone
      onPointerDown={(e) => (onControl(e) ? cancelPendingOpen() : onPointerDown(e))}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => !onControl(e) && endHold()}
      onPointerLeave={onPointerLeaveCancel}
      onPointerCancel={onPointerLeaveCancel}
      onContextMenu={(e) => e.preventDefault()}
      // The "we don't know yet" placeholder — before metadata (or a
      // server-known width/height) arrives, 4/5 is just a reasonable guess,
      // never a ceiling applied to a KNOWN ratio (see aspect.ts's 2026-08-17
      // reversal note — `ratio` itself is the media's true, unclamped shape).
      style={fit === "frame" ? feedFrameStyle(ratio) : { aspectRatio: ratio ?? 4 / 5 }}
      className={cn(
        // 🔴 BACK IN THE AVATAR COLUMN, NO SPECIAL ALIGNMENT NEEDED (owner,
        // 2026-08-18: "single video... shouldn't break through the avatar
        // left area" — this reverses the SAME day's earlier `mr-auto`/
        // "break out to a wider box" experiment). This wrapper is a normal
        // in-flow block inside the caption's own column again, so there is
        // no extra horizontal slack to manage with a margin trick — it
        // simply fills that column's width like any other block element.
        // `isolate`: the blurred backdrop below is `-z-10`; without its own
        // stacking context it rendered BEHIND this box's black and was never
        // seen — the side bars stayed black (owner, 2026-10-08).
        "group relative isolate touch-pan-y select-none overflow-hidden rounded-2xl bg-black [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
        // Twitter-style: full width, the media's OWN true aspect ratio — a
        // HEIGHT ceiling, never a ratio clamp, so it can't disagree with the
        // clip's true shape (no letterboxing/cropping). A same-day tightening
        // to 45vh (2026-08-17) had shrunk WIDTH too, but that was because
        // width and height were still locked together at the time (a plain
        // `w-full` on the CALLER fighting this box's own sizing — see
        // feed-post-card.tsx). That coupling is gone now: this wrapper is a
        // normal in-flow block box, so its width comes from the normal block
        // layout algorithm regardless of what `max-h` does to its height —
        // `aspect-ratio` only ever supplies the auto dimension (height) here,
        // never re-derives width once max-height clamps it. Confirmed before
        // lowering this a second time (owner, 2026-08-17: "reduce the length
        // of 16:9 videos in feed card but don't reduce the width, the width
        // must be fixed or wider") — a tall/portrait clip now genuinely gets
        // shorter without losing an inch of width; the space this removes
        // from the top/bottom is picked up by the blurred backdrop below,
        // same as any other letterboxed shape.
        /*
          🔴 `lg:w-fit` IS THE BLACK-BAR FIX (owner, 2026-08-18: "on large
          view, 16:9 and all videos display like this, leave a black blank
          space"). On lg this wrapper drops its aspect-ratio and becomes a
          flex box, while the video inside sizes itself intrinsically under
          `lg:max-h-[60vh]`. So a tall clip capped by that max-height ends up
          NARROWER than the wrapper — and the wrapper, being a normal
          full-width block, kept painting its `bg-black` across the leftover
          span. That black gap is the wrapper, not the video. `w-fit` makes
          the wrapper hug the clip's real rendered width so there is no
          leftover span to paint; `max-w-full` keeps a wide clip from
          overflowing the card. With no slack left inside, alignment is
          decided entirely by `mr-auto` above.
        */
        fit === "frame" ? "w-full" : "max-h-[60vh] lg:flex lg:!aspect-auto lg:w-fit lg:max-w-full lg:max-h-[60vh] lg:items-center lg:justify-center",
        className,
      )}
    >
      {/*
        🔴 BLURRED BACKDROP (owner, 2026-08-17: "the feed card shows the black
        side background for a second each time i enter the feed page"). Real
        cause: this wrapper's shape starts from a GUESS — either the `4/5`
        fallback (no stored dims yet) or a seeded `width`/`height` that can
        still differ slightly from what `onLoadedMetadata` later measures —
        so there's a brief window where the box doesn't yet match the clip's
        true shape. `FeedImage` already solves the identical problem with a
        blurred, scaled `object-cover` copy of its own image filling that gap
        instead of showing raw black; this is the same fix, using the
        `poster` frame this component already has on hand. Once the box
        resizes to the correct ratio, this is fully covered and invisible.
      */}
      {/* the frame is the clip's own shape (feed-frame.ts), so there is no gap for a blurred backdrop to fill */}
      {fit !== "frame" && poster && !posterBroken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={poster}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 h-full w-full scale-110 object-cover opacity-90 blur-2xl"
          onError={() => setPosterBroken(true)}
        />
      ) : null}

      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={video}
        // the Reels hand-over finds the clip by this (smart-feed openViewer → handOffFeedVideo)
        data-post-video={postId ?? undefined}
        // Source (HLS or MP4, seeked to a first frame when there's no poster) is
        // attached imperatively by useAdaptiveSource when near the viewport.
        //
        // No `poster` once it's known broken — the native attribute has no
        // reliable error event of its own, so a failed fetch there falls
        // through to the BROWSER's own default broken-image glyph with
        // nothing this component can catch or replace. The controlled `<img>`
        // cover overlay below (which DOES have `onError`) is the only poster
        // rendering path once a failure is detected.
        poster={posterBroken ? undefined : (poster ?? undefined)}
        loop
        muted
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        playsInline
        preload={priority ? "auto" : "metadata"}
        /*
          🔴 NO press or hover transform on the clip (owner, 2026-08-11: "like
          videos be fixed in position even if they were press and hold, to avoid
          movement of the video during press and hold or hover").

          It used to carry `active:scale-[0.985]`, added as generic "lift on
          touch" press feedback. That is the right instinct for a BUTTON and the
          wrong one here, because on this element press-and-hold is a real,
          sustained gesture — it pauses playback — so the scale was not a
          momentary tap flash: the video shrank and SAT there, visibly smaller,
          for as long as a finger rested on it. Playing video is the one thing on
          the page whose stillness is load-bearing, and the pause indicator
          already gives the gesture unambiguous feedback.
        */
        className={fit === "frame" ? "pointer-events-none h-full w-full object-cover" : "pointer-events-none h-full max-h-[60vh] w-full object-cover lg:h-auto lg:max-h-[60vh] lg:w-auto"}
        draggable={false}
        // Keyboard access (owner spec, 2026-08-17: "Keyboard users can still
        // open media") — purely additive: Enter/Space opens directly,
        // bypassing the tap/double-tap/hold pointer state machine above
        // entirely rather than routing through it, since there's no
        // keyboard analog for "hold" or "double-press" here. Wow already has
        // its own independent, keyboard-reachable button in the action row.
        onLoadedMetadata={() => {
          const v = video.current;
          if (!v || !v.videoWidth || !v.videoHeight) return;
          // The clip's real, unclamped ratio — the element is the authority
          // here (a stored dimension can be stale or wrong, and by now we
          // have the real thing); tallness is bounded only by the max-h
          // safety net on the wrapper/element, not by this value.
          /*
            🔴 THE FRAME NEVER CHANGES SIZE ONCE DRAWN (owner 2026-10-12: "medias should never
            shrink or expand when tapped"). A stored shape wins; the measured one is used only
            when nothing was stored. The clip always FILLS the frame (object-cover, poster and
            video alike), so playing, pausing or tapping can never swap "fill" for a smaller
            letterboxed picture.
          */
          setRatio((cur) => cur ?? clampRatio(v.videoWidth, v.videoHeight));
          // Resume where this post's video last stopped (tab switch, viewer
          // close, remount) — the feed never "restarts from the top".
          const resumeAt = getPlaybackPosition(postId);
          if (resumeAt !== null && Math.abs(v.currentTime - resumeAt) > 1) v.currentTime = resumeAt;
        }}
        onPause={() => {
          setPaused(true);
          const v = video.current;
          if (v) {
            savePlaybackPosition(postId, v.currentTime, v.duration);
            if (postId && Number.isFinite(v.duration) && v.duration > 0) {
              recordWatch(postId, v.currentTime * 1000, v.duration * 1000, "feed");
            }
          }
        }}
        onPlay={() => {
          setPaused(false);
          video.current && claimPlayback(video.current);
        }}
        onPlaying={() => {
          setCovered(false);
          if (postId) recordView(postId);
        }}
      />

      {/* Cover — shows the poster until the first frame actually plays, so a
          not-yet-decoded clip never flashes a blank black screen. `onError`
          is the actual fix for the browser's own broken-image glyph on a
          bad connection (see `posterBroken` above) — on failure this just
          stops rendering, leaving the plain `bg-black` wrapper: blank, not
          broken. */}
      {covered && poster && !posterBroken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={poster}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          onError={() => setPosterBroken(true)}
        />
      ) : null}

      {/*
        🔴 NO CENTRE PAUSE OVERLAY (owner, 2026-10-08: "make feed video card not
        to show hover"). Press-and-hold still pauses while held, but the big
        disc it drew in the middle of the frame appeared on every resting
        finger — including the start of a scroll — and sat over the picture.
        The top-right Play/Pause control already shows the state.
      */}

      {/*
        Play/pause + mute, as one control cluster in the top-right (owner,
        2026-08-23: "Add a play button at the top of every video next to the
        sound button... it should blend inside the video").

        ── Why an explicit button when tap-and-hold already pauses ───────────
        Press-and-hold pauses only WHILE held, and it is undiscoverable — there
        is nothing on screen suggesting it exists. This is the ordinary,
        visible control every video player has, and it latches: press once to
        stop, press again to resume.

        It shares the mute button's exact treatment (translucent black,
        backdrop-blurred, same size) so the two read as one cluster rather than
        as a control bolted on beside one — "blend inside the video" rather
        than sit on top of it. The pair moved into a flex row so neither has to
        know the other's width.

        The top-LEFT corner is now free: the views badge that used to live
        there moved out below the card (feed-post-card.tsx), which is what
        makes room for this without crowding the frame.
      */}
      {/* the control zone: 44 px targets, and padding around them that never opens reels (see cancelPendingOpen) */}
      {/* owner, 2026-10-23: brought DOWN to the bottom-right — at the top they sat under the floating glass feed header */}
      <div data-control className="absolute bottom-0 right-0 z-10 flex items-center gap-0.5 p-1">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={paused ? "Play" : "Pause"}
          className="group/ctl flex h-11 w-11 items-center justify-center rounded-full"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition group-hover/ctl:bg-black/65">
            {paused ? <Play className="ml-0.5 h-4 w-4 fill-white" /> : <Pause className="h-4 w-4 fill-white" />}
          </span>
        </button>
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
          className="group/ctl flex h-11 w-11 items-center justify-center rounded-full"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition group-hover/ctl:bg-black/65">
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </span>
        </button>
      </div>

      {/*
        🔴 EXPAND BUTTON REMOVED (owner, 2026-08-18: "remove the zoom button on
        my feed card, is causing visual noise"). A tap on the clip itself
        already opens the same fullscreen reel this button used to — see
        `onPointerUp` below — so nothing is lost, only the redundant icon.
      */}

      {/*
        Double-tap Wow burst — shared across every media surface now (owner,
        2026-08-18: "reels, feed, multi post, single post, video post should
        use one wow animation and haptic sound"), and portaled out of this
        box's own `overflow-hidden` — see wow-burst.tsx's own doc comment for
        why a portal instead of restructuring this component's already
        three-times-revised sizing CSS.
      */}
      <WowBurst burstKey={burst} anchorRef={wrap} />

      {children}
    </div>
  );
}
