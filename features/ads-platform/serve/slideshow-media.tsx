"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import { SLIDESHOW_SECONDS, slideAt, slideStartMs } from "@/lib/ads-platform/slides";
import { cn } from "@/lib/utils";

/**
 * 🔴 A SLIDESHOW AD (0334 — owner, 2026-12-02): 2 to 5 images that share 15 s (5 → 3 s each, 3 → 5 s, 2 → 7.5 s) and repeat,
 * with the advertiser's own track. The viewer may slide them by hand or stop them.
 *
 *   · the show's CLOCK (which slide shows) and the WATCHED time are kept apart: sliding by hand moves the clock, never the
 *     watched time — so a swipe can never shorten the ad, and "ended" fires only after 15 s really watched (and every 15 s after)
 *   · it runs only while `active` (on screen, not under a dialog, tab shown) and not paused; a pause stops the clock, the
 *     watched time and the track together
 *   · the track starts with the first slide, follows a hand slide, restarts when the slides repeat, and is cut at 15 s
 *   · a pause or a resume is announced as a `pause` / `playing` event on the show's root (`data-ad-clock`), exactly as a video
 *     ad's are, so a full-screen ad's skip countdown holds while the slideshow is stopped (self-interstitial.tsx)
 *   · one timer at a time, 4 a second, only while running — never an animation frame loop (the phone-heat law)
 */

export interface SlideControl {
  /** stop or resume; returns whether it is now paused */
  toggle: () => boolean;
  next: () => void;
  prev: () => void;
}

const TICK_MS = 250;
const CYCLE_MS = SLIDESHOW_SECONDS * 1000;

export function SlideshowMedia({
  slides,
  audio,
  alt,
  fit,
  eager,
  active,
  audible,
  onAudioEl,
  onSoundBlocked,
  onIndex,
  onPausedChange,
  onProgress,
  onStart,
  onLoaded,
  onCycle,
  onFail,
  className,
  control,
}: {
  slides: string[];
  audio: string | null;
  alt: string;
  fit: "cover" | "contain";
  eager: boolean;
  /** may run now: on screen, not under a dialog, tab shown */
  active: boolean;
  audible: boolean;
  /** the track's element (the caller's speaker toggles it), or null when there is none */
  onAudioEl?: (el: HTMLAudioElement | null) => void;
  /** the browser refused the track's sound without a tap: it plays muted, the speaker says so */
  onSoundBlocked?: () => void;
  onIndex?: (index: number) => void;
  onPausedChange?: (paused: boolean) => void;
  /** watched fraction of the current 15 s, 0–1 */
  onProgress?: (fraction: number) => void;
  /** it really started running (the first time) */
  onStart?: () => void;
  /** the first slide arrived */
  onLoaded?: (w: number, h: number) => void;
  /** 15 s more watched — the slideshow's "ended" */
  onCycle?: () => void;
  onFail?: () => void;
  className?: string;
  control?: Ref<SlideControl>;
}) {
  const n = slides.length;
  const root = useRef<HTMLDivElement | null>(null);
  const track = useRef<HTMLAudioElement | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  // the show's clock (ms into the 15 s) and the watched time — both advance only while running
  const clock = useRef(0);
  const watched = useRef(0);
  const cycles = useRef(0);
  const started = useRef(false);
  const running = active && !paused;

  const cb = useRef({ onIndex, onProgress, onStart, onCycle, onPausedChange, onSoundBlocked });
  cb.current = { onIndex, onProgress, onStart, onCycle, onPausedChange, onSoundBlocked };

  // a new set of slides is a new show
  useEffect(() => {
    clock.current = 0;
    watched.current = 0;
    cycles.current = 0;
    started.current = false;
    setIndex(0);
    setPaused(false);
  }, [slides]);

  const seekTrack = (ms: number) => {
    const a = track.current;
    if (!a) return;
    try {
      a.currentTime = Math.max(0, ms / 1000);
    } catch {
      /* not loaded yet: it starts from 0 */
    }
  };

  // the clock: one timeout at a time, only while running
  useEffect(() => {
    if (!running || n === 0) return;
    if (!started.current) {
      started.current = true;
      cb.current.onStart?.();
    }
    let last = performance.now();
    let t = 0;
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(1000, now - last);
      last = now;
      clock.current += dt;
      watched.current += dt;
      if (clock.current >= CYCLE_MS) {
        // the slides repeat — and the track with them
        clock.current %= CYCLE_MS;
        seekTrack(clock.current);
      }
      // the track is cut at the 15 s of the show
      const a = track.current;
      if (a && !a.paused && a.currentTime >= SLIDESHOW_SECONDS) a.pause();
      const i = slideAt(clock.current, n);
      setIndex((cur) => (cur === i ? cur : i));
      cb.current.onProgress?.(Math.min(1, (watched.current - cycles.current * CYCLE_MS) / CYCLE_MS));
      if (watched.current >= (cycles.current + 1) * CYCLE_MS) {
        cycles.current += 1;
        cb.current.onCycle?.();
      }
      t = window.setTimeout(tick, TICK_MS);
    };
    t = window.setTimeout(tick, TICK_MS);
    return () => window.clearTimeout(t);
  }, [running, n]);

  useEffect(() => {
    cb.current.onIndex?.(index);
  }, [index]);

  // the track follows the clock: plays while running (sound only when audible), stops with a pause
  useEffect(() => {
    const a = track.current;
    if (!a) return;
    a.muted = !audible;
    if (running && clock.current / 1000 < SLIDESHOW_SECONDS) {
      void a.play().catch(() => {
        if (a.muted) return;
        a.muted = true;
        cb.current.onSoundBlocked?.();
        void a.play().catch(() => {});
      });
    } else a.pause();
  }, [running, audible]);

  // a pause or a resume is announced like a video's, so a countdown can hold with it
  const announced = useRef<boolean | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || announced.current === running) return;
    if (announced.current !== null || running) el.dispatchEvent(new Event(running ? "playing" : "pause"));
    announced.current = running;
  }, [running]);

  const jump = (to: number) => {
    const i = ((to % n) + n) % n;
    clock.current = slideStartMs(i, n);
    seekTrack(clock.current);
    setIndex(i);
  };
  useImperativeHandle(
    control,
    () => ({
      toggle: () => {
        const next = !paused;
        setPaused(next);
        cb.current.onPausedChange?.(next);
        // inside the tap: the browser now allows the track to play
        if (!next && track.current && clock.current / 1000 < SLIDESHOW_SECONDS) void track.current.play().catch(() => {});
        return next;
      },
      next: () => jump(index + 1),
      prev: () => jump(index - 1),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [paused, index, n],
  );

  return (
    <div ref={root} data-ad-clock="" data-paused={paused ? "" : undefined} className={cn("relative h-full w-full", className)}>
      {slides.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- CDN creatives at their slot size; next/image would proxy them through Vercel
        <img
          key={src + i}
          src={src}
          alt={i === index ? `${alt} — slide ${i + 1} of ${n}` : ""}
          aria-hidden={i === index ? undefined : true}
          loading={eager || i === 0 ? "eager" : "lazy"}
          decoding="async"
          className={cn(
            "absolute inset-0 h-full w-full transition-opacity duration-500 ease-out motion-reduce:transition-none",
            fit === "cover" ? "object-cover" : "object-contain",
            i === index ? "opacity-100" : "opacity-0",
          )}
          onLoad={i === 0 ? (e) => onLoaded?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight) : undefined}
          onError={onFail}
        />
      ))}
      {audio ? (
        <audio
          ref={(el) => {
            track.current = el;
            onAudioEl?.(el);
          }}
          src={audio}
          preload="auto"
          muted
        />
      ) : null}
    </div>
  );
}
