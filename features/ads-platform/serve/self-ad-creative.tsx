"use client";

import { adMaySound, adSoundForced, obeySilentSwitchWhileAudible, soundOnFirstTap } from "@/lib/media/ad-sound-play";
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type Ref } from "react";

import type { EligibleAd } from "@/lib/ads-platform/eligibility";
import { FIT_RULE } from "@/lib/ads-platform/media-spec";
import { promotedCta, promotedStopAt } from "@/lib/ads-platform/promote-play";
import { markCreativeFailed } from "@/lib/ads-platform/serving-state";
import { registerAutoplay, reportVisibility, visibleScore } from "@/lib/media/feed-autoplay";
import { claimPlayback, isSuspended, releasePlayback } from "@/lib/media/video-coordinator";
import { dialogCovers } from "@/lib/ui/modal-open";
import { cn } from "@/lib/utils";

import { newAdView, observeImpression, trackAdEvent, type AdView } from "../ad-events-client";
import { adSoundForZone, adSoundOn, setAdSound, useAdSound } from "./ad-sound";
import { SlideshowMedia, type SlideControl } from "./slideshow-media";

/**
 * ONE paid creative on screen — the only place a self-serve ad's media is
 * rendered, whatever the placement.
 *
 *   · media straight from the storage CDN (`ad.media`) — never through Vercel
 *     or Railway; only THIS creative is fetched, never the pool
 *   · `loaded` when the media arrives, `impression` only after the IAB rule
 *     (`observeImpression`: ≥50 % visible for one continuous second)
 *   · a video plays only while it is at least half on screen, claims the shared
 *     video coordinator so no other clip decodes beside it, and gives its
 *     source back when it unmounts
 *   · a failed image/video is marked failed for the session and the renderer
 *     is told to move on — it is never retried and never shown broken
 *
 * Each mount is a NEW view (a rotation to the next ad is a new view).
 */
/* Sound plays on its own only at Download complete (owner, 2026-12-01) — lib/media/ad-sound-play.ts SOUND_ZONES; elsewhere an ad
   starts muted with its speaker, and the History grid has none. */

export function SelfAdCreative({
  ad,
  placement,
  page,
  fit = FIT_RULE,
  loop = true,
  eager = false,
  backdrop: withBackdrop = true,
  className,
  mediaClassName,
  onFail,
  onEnded,
  onPlaying,
  onView,
  onSize,
  onProgress,
  soundAt = "bottom",
  onVideo,
  ownsSurface = false,
  slideControl,
  onSlideIndex,
  onSlidePaused,
  soundGate,
}: {
  /**
   * 🔴 THE DOWNLOAD REWARD AD NEEDS ITS SOUND (owner, 2026-12-02: "users who mute the download reward ad will be asked to unmute to
   * get the download reward, or upgrade to Pro to stop reward ads"). Where set (the Download complete moments), a viewer who MUTES
   * the ad stops it — its countdown holds with it — and is asked to turn the sound back on, beside `pro` (Skip forever with Pro).
   */
  soundGate?: { pro: ReactNode };
  /** 0334: a slideshow's hand controls (the full-screen layout's tap and swipe), its showing slide, and its stopped state */
  slideControl?: Ref<SlideControl>;
  onSlideIndex?: (index: number) => void;
  onSlidePaused?: (paused: boolean) => void;
  /**
   * The ad IS the full-screen surface (a Reels slide), not a card under one. The Reels deck holds
   * suspendPlayback() for its whole life so feed videos behind it stay paused — which also kept its
   * own ad slide from ever autoplaying (owner 2026-10-17: "the video ad doesn't auto play in reels").
   * Such an ad ignores the suspension; it still plays only while half visible and the tab is shown.
   */
  ownsSurface?: boolean;
  /** the video's played fraction, 0–1 (the full-screen layout's progress line) */
  onProgress?: (fraction: number) => void;
  /** where the sound control sits: the corner of a card, or the full-screen layout's right-hand rail */
  soundAt?: "bottom" | "rail";
  /** the <video> element (the full-screen layout's tap-to-pause) */
  onVideo?: (el: HTMLVideoElement | null) => void;
  ad: EligibleAd;
  placement: string;
  page: string;
  fit?: "cover" | "contain";
  loop?: boolean;
  /** the visible top banner is above the fold; everything else is lazy */
  eager?: boolean;
  /** false when the box already has the creative's own shape (the card) — nothing to fill, nothing to fetch */
  backdrop?: boolean;
  className?: string;
  mediaClassName?: string;
  onFail?: () => void;
  onEnded?: () => void;
  /** the video actually started playing (a rotating banner starts its clock here) */
  onPlaying?: () => void;
  /** the view, for a caller that tracks more (click, interstitial_view, reward events) */
  onView?: (view: AdView) => void;
  /** the media's real pixel size once loaded (the top strip takes this shape, not the stored one) */
  onSize?: (w: number, h: number) => void;
}) {
  const host = useRef<HTMLDivElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  // 0334: a slideshow (2+ slides) — its track is the sound element; with fewer slides it is shown as its cover image
  const isSlides = ad.mediaType === "slides" && (ad.slides?.length ?? 0) >= 2;
  const track = useRef<HTMLAudioElement | null>(null);
  const soundEl = (): HTMLMediaElement | null => video.current ?? track.current;
  const [slidesActive, setSlidesActive] = useState(false);
  /*
    🔴 THE VIDEO AD WAS BANNED BY ITS OWN CLEANUP (owner 2026-10-12: two ads in the download-result
    slot, the video showing ~1 time in 12). Unmounting a video ad empties its src to free the
    decoder — and an emptied src fires the element's "error" event, which ran `fail` and marked
    the creative failed for the whole session. Every video ad got ONE showing per visit, the image
    kept rotating. An error we caused ourselves (unmounting, an emptied src, an abort) is now
    ignored; only a real load failure counts.
  */
  const unmounting = useRef(false);
  const view = useMemo(() => newAdView({ campaignId: ad.c, creativeId: ad.cr, placement, page }), [ad.c, ad.cr, placement, page]);

  useEffect(() => {
    onView?.(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    const el = host.current;
    return el ? observeImpression(el, view) : undefined;
  }, [view]);

  /*
    Sound (owner, 2026-10-10: "let video ads play their audio, but users should
    be able to mute"). Tried WITH sound; a browser that refuses sound without a
    tap gets it muted instead and the button says "Tap for sound". The choice is
    the session's (./ad-sound.ts) — muting one ad mutes them all.
  */
  const soundOn = useAdSound();
  const [soundBlocked, setSoundBlocked] = useState(false);
  /*
    🔴 SOUND (owner, 2026-12-01): a video ad plays WITH sound on its own only at Download complete (lib/media/ad-sound-play.ts
    SOUND_ZONES) — un-muted before it plays, even if an earlier ad was muted. Everywhere else it starts MUTED and keeps its
    speaker ("video ads on the landing / Download page don't play sound or even have a play sound button"): a tap turns on THIS
    ad's sound — never the session's, so no other ad ever starts aloud. The History grid's tiles never play sound and show no
    speaker (owner, 2026-11-01).
  */
  const autoSound = adMaySound(placement);
  // the feed: sound on whatever was chosen elsewhere, and no mute (owner, 2026-12-02)
  const forced = adSoundForced(placement);
  const noSpeaker = placement === "history_grid";
  if (autoSound) adSoundForZone(placement);
  const [tapped, setTapped] = useState(false);
  const tappedRef = useRef(false);
  tappedRef.current = tapped;
  /*
    🔴 SILENCED BY A NEWER SOUND (owner, 2026-12-04: the result card's video ad kept its sound under the download reward ad).
    lib/media/one-audible.ts mutes this ad when another starts with sound; then its sound counts as held back (soundBlocked —
    so every ad type, the feed's too, shows its speaker) and `silenced` keeps "the first tap anywhere" from turning it on
    again (that tap would be on the ad above it): only ITS OWN speaker brings the sound back.
  */
  const [silenced, setSilenced] = useState(false);
  const audible = forced ? !soundBlocked : autoSound ? soundOn && !soundBlocked : tapped && !soundBlocked;
  const audibleRef = useRef(audible);
  audibleRef.current = audible;
  // the viewer muted a reward ad that needs its sound: it waits, asking for the sound back (soundGate)
  const [gated, setGated] = useState(false);
  const gatedRef = useRef(false);
  gatedRef.current = gated;
  useEffect(() => {
    const v = video.current ?? track.current;
    if (v) v.muted = !audible;
  }, [audible]);
  useEffect(() => {
    const v = video.current ?? track.current;
    if (!v) return;
    const onVolume = () => {
      if (v.muted && audibleRef.current) {
        setSilenced(true);
        setSoundBlocked(true);
      }
    };
    v.addEventListener("volumechange", onVolume);
    return () => v.removeEventListener("volumechange", onVolume);
  }, []);
  /*
    🔴 HEARD ONCE, ALWAYS HEARD (owner, 2026-12-02: "even when I tap it [the sound comes on], then if I scroll, it mutes"). Once this
    ad has played WITH sound — the browser allowed it, the first tap turned it on, or the speaker did — scrolling away and back
    resumes it with its sound at once: never muted again first, which an iPhone answers by pausing it (and the fallback muted it).
  */
  const heardRef = useRef(false);
  // the browser held back a sound this ad should have: the visitor's first tap anywhere turns it on (owner, 2026-12-02)
  useEffect(() => {
    if (!soundBlocked || gated || silenced) return;
    const wants = forced || (autoSound ? adSoundOn() : tappedRef.current);
    const el = video.current ?? track.current;
    if (!wants || !el) return;
    return soundOnFirstTap(el, () => {
      heardRef.current = true;
      setSoundBlocked(false);
    });
  }, [soundBlocked, gated, silenced, forced, autoSound]);
  const toggleSound = (e: MouseEvent<HTMLButtonElement>) => {
    // the ad itself is a link — the speaker must never open it
    e.preventDefault();
    e.stopPropagation();
    // the feed's speaker only turns the sound ON (it shows only while the browser holds the sound back)
    setSound(forced ? true : !audible);
  };
  const setSound = (next: boolean) => {
    const v = soundEl();
    if (forced) {
      /* the feed's sound is not a choice: nothing to remember */
    } else if (autoSound) setAdSound(next);
    else setTapped(next);
    setSoundBlocked(false);
    setSilenced(false);
    // muting a reward ad that needs its sound stops it and asks for the sound back; turning it on lets it go on
    const gate = !!soundGate && !next;
    setGated(gate);
    gatedRef.current = gate;
    // turned on by the viewer's own tap: from now on it resumes with sound
    if (next) heardRef.current = true;
    if (v) {
      v.muted = !next;
      if (gate) video.current?.pause();
      // inside the tap, so the browser now allows sound (a stopped slideshow's track waits for its resume)
      else if (next && v.paused && (v instanceof HTMLVideoElement || slidesActive)) void v.play().catch(() => {});
    }
  };

  /*
    A video plays only while it is at least half visible — never in the background.
    🔴 THE RESULT CARD'S VIDEO ALWAYS PLAYS (owner, 2026-12-02: "make videos on the result card always play"): there it plays while
    ANY part of it is on screen, and starts again when the member comes back to the tab.
    🔴 NEVER SOUND BEFORE PICTURE (same day: "the sound shouldn't start playing before the video shows and plays"): an ad always
    starts MUTED; its sound comes on only once its first frame is on screen. Where the browser then refuses the sound (it pauses
    the video), it goes on muted and the speaker says "Tap for sound".
  */
  const alwaysPlay = placement === "download_result_banner";
  /*
    🔴 NEVER A STOP, A LOAD OR A HANG WHILE SCROLLING (owner, 2026-12-02: "if I scroll on a video ad on the Download, landing and
    feed pages it stops; some need a full reload to play; some hang … video ads in all pages must warm up and play ahead").
      · the video BUFFERS AHEAD (preload auto): the banner mounts it about two screens before it arrives (self-ad-banner.tsx)
      · it STARTS once a small part (15 %) is on screen and KEEPS PLAYING while any part is — it stops only when fully off it
      · it is re-checked on every 10 % of scroll, so a pause by anything else (another player, a dialog that closed) never sticks
      · in the FEED it joins the feed's one autoplay election (lib/media/feed-autoplay.ts) instead of fighting the posts' videos
        for the player — which paused it for good — with its visible share counted double, so it wins at about a quarter shown
      · full volume, every time
  */
  const inFeed = placement === "feed_banner";
  useEffect(() => {
    const v = video.current;
    unmounting.current = false; // a new creative in the same frame: its real failures count again
    if (!v || typeof IntersectionObserver === "undefined") return;
    v.preload = "auto";
    v.volume = 1;
    let ratio = 0;
    let feedTurn = false;
    const START_RATIO = 0.15;
    const visibleEnough = () => (inFeed ? feedTurn && ratio > 0 : ratio > 0 && (alwaysPlay || !v.paused || ratio >= START_RATIO));
    const soundAfterFirstFrame = () => {
      const want = forced || (autoSound ? adSoundOn() : tappedRef.current);
      if (!want) return;
      const on = () => {
        if (unmounting.current || v.paused || gatedRef.current) return;
        /*
          🔴 NEVER UN-MUTE BEFORE THE VISITOR HAS TOUCHED THE PAGE (owner, 2026-12-02: "video ads now show as an image in the feed").
          Un-muting a playing video before any tap makes Safari and Chrome PAUSE it — the ad froze on its poster. Before the first
          tap it keeps playing muted and the first tap brings the sound (soundOnFirstTap); after one, the browser allows it.
        */
        const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
        if (ua && !ua.hasBeenActive) {
          setSoundBlocked(true);
          return;
        }
        v.muted = false;
        // a browser that still refuses pauses the video: whatever it did to `muted`, it plays on muted and the next tap brings the sound
        window.setTimeout(() => {
          if (unmounting.current || gatedRef.current || v.ended) return;
          // (paused because it scrolled away meanwhile is not a refusal — it is left alone)
          if (v.paused && visibleEnough() && document.visibilityState === "visible") {
            v.muted = true;
            setSoundBlocked(true);
            void v.play().catch(() => {});
          } else if (!v.muted) heardRef.current = true;
        }, 250);
      };
      const rv = v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
      if (typeof rv.requestVideoFrameCallback === "function") rv.requestVideoFrameCallback(on);
      else if (v.readyState >= 3) on();
      else v.addEventListener("playing", on, { once: true });
    };
    const start = () => {
      // never starts under a dialog that covers it (owner 2026-10-16: no sound in the background), nor while the viewer muted a
      // reward ad that needs its sound (soundGate)
      if (!visibleEnough() || document.visibilityState !== "visible" || (!ownsSurface && isSuspended()) || dialogCovers(v) || gatedRef.current) {
        v.pause();
        return;
      }
      // already playing (a scroll only crossed a line): leave its sound exactly as it is
      if (!v.paused) return;
      claimPlayback(v);
      const wants = forced || (autoSound ? adSoundOn() : tappedRef.current);
      // heard before: resume with its sound, straight away
      if (heardRef.current && wants) {
        v.muted = false;
        void v.play().catch(() => {
          // the browser asks for a new tap after all: muted, and the next tap brings the sound back
          v.muted = true;
          setSoundBlocked(true);
          void v.play().catch(() => {});
        });
        return;
      }
      // picture first: muted until its first frame shows
      v.muted = true;
      void v
        .play()
        .then(soundAfterFirstFrame)
        .catch(() => {
          /* autoplay refused outright (Low Power Mode): the first frame stays, nothing is broken */
        });
    };
    const unregister = inFeed
      ? registerAutoplay({
          el: v,
          play: () => {
            feedTurn = true;
            start();
          },
          pause: () => {
            feedTurn = false;
            v.pause();
          },
        })
      : () => {};
    const io = new IntersectionObserver(
      ([e]) => {
        ratio = e?.isIntersecting ? e.intersectionRatio : 0;
        if (inFeed) {
          // the feed's election decides; the ad's share counts double so a small scroll gives it the turn
          reportVisibility(v, e?.isIntersecting ? Math.min(1, visibleScore(e, window.innerHeight) * 2) : 0);
          if (ratio === 0) v.pause();
          return;
        }
        start();
      },
      { threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1] },
    );
    io.observe(v);
    // back in the app: on screen, it plays again at once
    const onVisible = () => {
      if (document.visibilityState === "visible") start();
    };
    document.addEventListener("visibilitychange", onVisible);
    // audible, it obeys the phone's silent switch where Safari allows it (lib/media/ad-sound-play.ts)
    const releaseSession = obeySilentSwitchWhileAudible(v);
    /*
      Owner 2026-10-16: "no sounds should play in background". A full-screen surface over this ad (the History
      player, the post / image viewers, the reel deck) holds suspendPlayback(), which pauses this video at once
      (it holds playback via claimPlayback) — and the observer above never starts it while one is open.
    */
    const onHidden = () => {
      if (document.visibilityState === "hidden") v.pause();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      unmounting.current = true;
      unregister();
      io.disconnect();
      releaseSession();
      document.removeEventListener("visibilitychange", onHidden);
      v.pause();
      releasePlayback(v);
      // give the decoder and the buffered bytes back (the error this fires is ignored, see above) — only when the element is gone:
      // the Download-complete pair keeps the SAME element for its second ad, whose src React has already set (self-interstitial.tsx)
      if (!v.isConnected) {
        v.removeAttribute("src");
        v.load();
      }
    };
  }, [view, ownsSurface, autoSound, alwaysPlay, inFeed]);

  /*
    0334: a SLIDESHOW runs on the same terms as a video — only while at least half on screen, never under a dialog, never in a
    hidden tab, never while a full-screen surface holds playback (unless it IS that surface). Its track takes part in the one-
    player rule and obeys the silent switch like a video's sound.
  */
  useEffect(() => {
    const el = host.current;
    if (!isSlides || !el || typeof IntersectionObserver === "undefined") return;
    let ratio = 0;
    const handle = { pause: () => setSlidesActive(false), get paused() { return false; } };
    const decide = () => {
      const ok = ratio >= 0.15 && document.visibilityState === "visible" && (ownsSurface || !isSuspended()) && !dialogCovers(el);
      setSlidesActive(ok);
      if (ok) claimPlayback(handle);
    };
    const io = new IntersectionObserver(([e]) => {
      ratio = e?.isIntersecting ? e.intersectionRatio : 0;
      decide();
    }, { threshold: [0, 0.15, 0.5] });
    io.observe(el);
    document.addEventListener("visibilitychange", decide);
    const a = track.current;
    const releaseSession = a ? obeySilentSwitchWhileAudible(a) : () => {};
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", decide);
      releaseSession();
      releasePlayback(handle);
      setSlidesActive(false);
    };
  }, [view, isSlides, ownsSurface]);

  const cta = promotedCta(ad);
  const fail = (e?: { currentTarget: HTMLVideoElement | HTMLImageElement }) => {
    const el = e?.currentTarget;
    if (unmounting.current) return;
    if (el instanceof HTMLVideoElement && (!el.getAttribute("src") || el.error?.code === 1 /* MEDIA_ERR_ABORTED */)) return;
    // Part 8: a load failure is reported (batched), so an admin sees a broken creative
    trackAdEvent(view, "load_failed");
    markCreativeFailed(ad.cr);
    onFail?.();
  };

  const alt = ad.headline ? `${ad.headline} — ad from ${ad.sponsor}` : `Ad from ${ad.sponsor}`;
  const media = cn("relative h-full w-full", fit === "cover" ? "object-cover" : "object-contain", mediaClassName);
  /*
    🔴 0208 (owner, 2026-10-09): every creative is shown WHOLE — never stretched,
    squeezed or cropped to fill its slot. Where the creative and the slot differ
    in shape, the space around it is a soft, blurred copy of the creative itself
    (its poster, for a video — never a second video decode), so the box reads as
    one picture instead of hard black bars.
  */
  const backdrop = fit === "contain" && withBackdrop && !isSlides ? (ad.mediaType === "video" ? ad.thumb : ad.media) : null;

  return (
    <div ref={host} className={cn("relative overflow-hidden", fit === "contain" && withBackdrop && (ad.mediaType === "video" ? "bg-black" : "bg-muted"), className)}>
      {backdrop ? (
        // eslint-disable-next-line @next/next/no-img-element -- the same CDN file, already fetched for the creative
        <img src={backdrop} alt="" aria-hidden loading={eager ? "eager" : "lazy"} decoding="async" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl" />
      ) : null}
      {isSlides ? (
        <SlideshowMedia
          slides={ad.slides!}
          audio={ad.audio ?? null}
          alt={alt}
          fit={fit}
          eager={eager}
          active={slidesActive && !gated}
          audible={audible}
          control={slideControl}
          onAudioEl={(el) => {
            track.current = el;
          }}
          onSoundBlocked={() => setSoundBlocked(true)}
          onIndex={onSlideIndex}
          onPausedChange={onSlidePaused}
          onProgress={onProgress}
          onLoaded={(w, h) => {
            onSize?.(w, h);
            trackAdEvent(view, "loaded");
          }}
          onStart={() => {
            trackAdEvent(view, "video_start");
            onPlaying?.();
          }}
          onCycle={() => {
            trackAdEvent(view, "video_complete");
            onEnded?.();
          }}
          onFail={() => {
            if (unmounting.current) return;
            trackAdEvent(view, "load_failed");
            markCreativeFailed(ad.cr);
            onFail?.();
          }}
        />
      ) : ad.mediaType === "video" ? (
        <video
          ref={(el) => {
            video.current = el;
            onVideo?.(el);
          }}
          src={ad.thumb ? ad.media : withFirstFrame(ad.media)}
          poster={ad.thumb ?? undefined}
          muted
          playsInline
          loop={loop}
          // buffered ahead — mounted about two screens early (self-ad-banner.tsx), so it starts the moment it is seen
          preload="auto"
          aria-label={alt}
          className={media}
          onLoadedMetadata={(e) => onSize?.(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
          onLoadedData={() => trackAdEvent(view, "loaded")}
          onPlaying={() => {
            trackAdEvent(view, "video_start");
            onPlaying?.();
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            // 0363: a promoted post plays its first part only (play_seconds) — then it ends, or starts over, as the file would
            const stop = promotedStopAt(ad, v.duration);
            if (stop !== null && v.currentTime >= stop) {
              if (loop) v.currentTime = 0;
              else {
                v.pause();
                trackAdEvent(view, "video_complete");
                onProgress?.(1);
                onEnded?.();
              }
              return;
            }
            const span = stop ?? v.duration;
            if (onProgress && span > 0 && Number.isFinite(span)) onProgress(Math.min(1, v.currentTime / span));
          }}
          onEnded={() => {
            trackAdEvent(view, "video_complete");
            onProgress?.(1);
            onEnded?.();
          }}
          onError={fail}
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a CDN creative at its own size; next/image would proxy it through Vercel
        <img
          src={ad.media}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          className={media}
          onLoad={(e) => {
            onSize?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight);
            trackAdEvent(view, "loaded");
          }}
          onError={fail}
        />
      )}
      {cta ? (
        // 0363: the whole ad is the link to the post (its destination), so this is words, not a second link
        <span className="pointer-events-none absolute bottom-2 left-2 z-30 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white ring-1 ring-inset ring-white/15 backdrop-blur-sm">{cta} ›</span>
      ) : null}
      {gated && soundGate ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-5 animate-in fade-in duration-200 motion-reduce:animate-none" role="alertdialog" aria-modal="false" aria-labelledby={`gate-${ad.cr}`}>
          <div className="w-full max-w-[320px] rounded-3xl bg-white/10 p-5 text-center text-white ring-1 ring-inset ring-white/20 backdrop-blur-md">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/15">
              <VolumeX className="h-6 w-6" aria-hidden />
            </span>
            <p id={`gate-${ad.cr}`} className="mt-3 text-[16px] font-bold leading-snug">Turn the sound on to get your download</p>
            <p className="mt-1 text-[13px] leading-snug text-white/75">This ad plays with sound. Or go Pro and never see ads again.</p>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSound(true);
              }}
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-bold text-black active:scale-[0.98] motion-reduce:active:scale-100"
            >
              <Volume2 className="h-4 w-4" aria-hidden /> Turn sound on
            </button>
            {soundGate.pro ? <div className="mt-2.5 flex justify-center">{soundGate.pro}</div> : null}
          </div>
        </div>
      ) : null}
      {(ad.mediaType === "video" || (isSlides && ad.audio)) && !noSpeaker && (!forced || soundBlocked) ? (
        <button
          type="button"
          onClick={toggleSound}
          // the guest feed's lock lets this one tap through: it only turns the sound on (features/feed/guest-feed-lock.tsx)
          data-guest-ok=""
          aria-label={audible ? "Mute ad" : "Turn ad sound on"}
          aria-pressed={!audible}
          className={cn(
            "absolute inline-flex items-center text-white transition",
            soundAt === "rail"
              ? // the TikTok-style rail: a round glass button at the rail's foot, just above the layout's CTA
                // block (its height is --ad-cta, set by fullscreen-video-ad.tsx), under the rail items
                "z-30 bottom-[calc(var(--ad-cta,4.125rem)+var(--ad-nav,0px)+1.625rem)] right-3 h-11 w-11 justify-center rounded-full bg-black/35 ring-1 ring-inset ring-white/15 active:scale-90 motion-reduce:active:scale-100"
              : "z-20 bottom-2 right-2 min-h-[2.25rem] gap-1 rounded-full bg-black/55 px-2.5 text-[11px] font-semibold hover:bg-black/70",
          )}
        >
          {audible ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
          {/* muted: say it can be turned on — always where sound is opt-in, and where the browser refused the automatic sound */}
          {!audible && (soundBlocked || !autoSound) ? (soundAt === "rail" ? <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-rose-500 ring-2 ring-black/40 motion-reduce:animate-none" /> : "Tap for sound") : null}
        </button>
      ) : null}
    </div>
  );
}

/**
 * A video ad with no poster shows its own first frame (owner, 2026-10-10, iPhone
 * screenshot: the History-grid ad was a black box). iOS Low Power Mode and data
 * saver refuse autoplay, and a video with no poster that never plays paints
 * black. A `#t=` media fragment makes Safari and Chrome load and show that frame
 * as the still; the fragment is never sent to the server, so caching is unchanged.
 */
export function withFirstFrame(url: string): string {
  return url.includes("#") ? url : `${url}#t=0.1`;
}

/** Record the click on this view, then let the link open the server-validated destination. */
export function trackAdClick(view: AdView | null): void {
  if (view) trackAdEvent(view, "click");
}

/** The destination's host, for a CTA label ("Visit example.com"). */
export function destinationHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
