"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";

import { wantsStill } from "@/features/downloads/hero-still";
import type { HeroVideoSlide } from "@/lib/hero-video/model";
import { cn } from "@/lib/utils";

import { heroVideoStore } from "./hero-video-store";
import { useHeroSwipe } from "./use-hero-swipe";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE HERO VIDEO SLIDESHOW — landing, /downloads and the Frenz AI hero
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-12-04: two cinematic videos take turns forever — Video 1 to its natural end, then Video 2, then Video 1
 * again — always starting muted, a speaker, Hide Text, never delaying the page; "smooth and professional, never lags on
 * small device with low gpu … users should be able to manually slide it". ONE config (lib/hero-video/model.ts, Admin →
 * Landing → Hero videos); the three pages render this component.
 *
 * ── First paint ──────────────────────────────────────────────────────────────
 * Poster 1 as a plain <img> (preloaded, high priority) under two <video>s with no `src` and preload="none": not one byte
 * of video is requested by the HTML. Chrome counts a video's first frame as LCP (measured), so the poster is what keeps
 * LCP early; an <img> paints sooner than a <video poster>.
 *
 * ── When video starts ────────────────────────────────────────────────────────
 * After `load`, then an idle moment, and only while the hero is on screen. Video 2 gets its file PREPARE_S seconds before
 * Video 1 ends (or the moment a visitor starts sliding to it) — the two never download together from the start.
 *
 * ── Turns ────────────────────────────────────────────────────────────────────
 * Automatic: on the real `ended` event, a 700 ms opacity cross-fade over the finished frame (never a dip to dark, never a
 * black frame). By hand: a swipe (use-hero-swipe.ts) drags both videos with the finger and settles with a short eased
 * slide, or the dots in the control pill. Every movement is transform/opacity only — compositor work; React does not
 * re-render while a finger moves (the transforms are written straight to the two elements, once per frame).
 *
 * ── Never lag (low-end phones) ───────────────────────────────────────────────
 *   · Reduce Motion, Data Saver, ≤ 2 cores, < 2 GB memory, a 2G connection: Poster 1, still — no video at all;
 *   · while playing, the player reads its own dropped frames (getVideoPlaybackQuality). A device that drops more than
 *     DROP_LIMIT of them twice in a row is "tired": the video stops on its current frame, the poster stays, and no video
 *     starts again for the rest of the visit (sessionStorage) — like the robot hero's onTired;
 *   · only the video on screen decodes; the other is paused. Nothing over the video blurs (globals.css .fz-hv).
 *
 * ── Sound ────────────────────────────────────────────────────────────────────
 * Muted on every load. Only the video on screen may be unmuted; the other is muted before any turn starts. The choice
 * follows the turns. A refused unmute keeps it muted and says so.
 *
 * ── Nobody looking ──────────────────────────────────────────────────────────
 * Off screen or a background tab: paused. Back: it carries on. Client navigation away and back resumes the same video at
 * the same second (browser cache; R2 serves the files immutable).
 */

/** The next video is given its file this many seconds before the current one ends. */
const PREPARE_S = 5;
/** The automatic cross-fade. */
const FADE_MS = 700;
/** The settle after a swipe (globals.css .fz-hv uses the same curve). */
const SLIDE_MS = 360;
/** How long a turn waits for the next video before replaying the current one. */
const READY_TIMEOUT_MS = 8000;
/** A stall shorter than this shows no spinner (Frenz AI hero only — the background hero shows its frame). */
const SPINNER_DELAY_MS = 600;
/** Dropped frames above this share, in two checks running, mean this device cannot play the hero smoothly. */
const DROP_LIMIT = 0.18;
const QUALITY_EVERY_MS = 3000;
const TIRED_KEY = "frenz:hero-video-tired";
/** The video starts this long after the page has loaded (then an idle moment) — the page's own work first. */
const START_AFTER_MS = 1500;
/** …and this long in the installed app, whose launch fetches the member's account, history and feed. */
const START_AFTER_MS_APP = 3500;
/** Less of the hero than this in view = scrolled away: paused and muted at once. */
const ON_SCREEN_RATIO = 0.75;

function installedApp(): boolean {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/** Where the slideshow was when the page was left (client navigation) — the same slides resume there. Not sound. */
let memory: { key: string; index: number; time: number } | null = null;

function tiredThisVisit(): boolean {
  try {
    return sessionStorage.getItem(TIRED_KEY) === "1";
  } catch {
    return false;
  }
}

/** A connection too slow for a hero video (2G / slow-2G); unknown counts as fine. */
function slowNetwork(): boolean {
  const c = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
  return c?.effectiveType === "2g" || c?.effectiveType === "slow-2g";
}

export function HeroVideoShow({
  slides,
  ratio,
  fill = false,
  className,
  overlay,
  controls,
  label = "Frenz showreel",
}: {
  /** 1–2 playable slides (lib/hero-video/model.ts publicHeroVideos). */
  slides: HeroVideoSlide[];
  /** The frame's shape (heroVideoRatio) when not `fill` — fixed in the first paint, so nothing moves. */
  ratio?: number;
  /**
   * Fill the parent: the landing / Download hero (owner's design, 2026-12-04) draws the video across the whole top of
   * the page, behind the header and the words, inside the hero's background layer (hero-fx.tsx). Its controls and its
   * swipe surface then live in the page (hero-video-controls.tsx, hero-swipe.tsx), reached through the store.
   */
  fill?: boolean;
  className?: string;
  /** Anything drawn over the top of the video (the Frenz AI page's pills). */
  overlay?: ReactNode;
  /** The control pill, over the video's lower right (the Frenz AI hero). */
  controls?: ReactNode;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const vids = useRef<(HTMLVideoElement | null)[]>([]);
  const posterImg = useRef<HTMLImageElement>(null);
  const [active, setActive] = useState(0);
  /** The video that just finished: held fully visible UNDER the incoming one for the fade, so nothing dips to dark. */
  const [under, setUnder] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const key = slides.map((s) => s.video).join("|");

  // Poster 1 is the largest thing on the first screen — hoisted into <head> as a high-priority preload (LCP)
  if (slides[0]?.poster) preload(slides[0].poster, { as: "image", fetchPriority: "high" });

  // the Frenz AI hero is its own swipe surface; the background hero's is in the page (hero-swipe.tsx)
  useHeroSwipe(fill ? null : box);

  useEffect(() => {
    const el = box.current;
    const list = vids.current.slice(0, slides.length).filter((v): v is HTMLVideoElement => !!v);
    if (!el || list.length !== slides.length || slides.length === 0) return;
    const n = slides.length;

    // muted on every load, whatever the browser would allow (owner: "ALWAYS start muted")
    for (const v of list) {
      v.muted = true;
      v.defaultMuted = true;
    }
    let soundOn = false;
    heroVideoStore.set({ sound: false, note: "", count: n, index: 0 });

    // no video at all where it cannot be smooth or is not wanted: Poster 1 only, nothing downloaded
    if (wantsStill() || slowNetwork() || tiredThisVisit()) return;

    const failed = new Set<number>();
    const given = new Set<number>();
    let cur = 0;
    let gone = false;
    let started = false;
    let onScreen = false;
    let turning = false;
    let sliding = false;
    let idle = 0;
    let timer = 0;
    let spin = 0;
    let readyWait = 0;
    let quality = 0;
    let fadeDone = 0;
    let badChecks = 0;
    let lastQ = { total: 0, dropped: 0 };
    const offs: (() => void)[] = [];
    const on = <K extends keyof HTMLMediaElementEventMap>(v: HTMLVideoElement, type: K, fn: (e: HTMLMediaElementEventMap[K]) => void) => {
      v.addEventListener(type, fn);
      offs.push(() => v.removeEventListener(type, fn));
    };
    const say = (text: string) => {
      heroVideoStore.set({ note: text });
      window.setTimeout(() => {
        if (heroVideoStore.get().note === text) heroVideoStore.set({ note: "" });
      }, 3500);
    };

    const resume = memory && memory.key === key && memory.index < n ? memory : null;
    const show = (i: number) => {
      cur = i;
      setActive(i);
      heroVideoStore.set({ index: i });
    };
    if (resume) show(resume.index);

    /** Give slide i its file (once). Its poster first, so a turn before its first frame shows a picture, never black. */
    const give = (i: number) => {
      if (given.has(i) || failed.has(i)) return;
      given.add(i);
      const v = list[i]!;
      // Video 1 needs none — the <img> under it already shows Poster 1
      if (!v.poster && i !== 0) v.poster = slides[i]!.poster;
      v.preload = "auto";
      v.src = slides[i]!.video;
      v.load();
    };
    const otherOf = (i: number) => (i + 1) % n;
    const looking = () => onScreen && !document.hidden;

    /** Play v; with sound if the visitor chose it, falling back to muted (and saying so) when the browser refuses. */
    const playOne = async (v: HTMLVideoElement): Promise<boolean> => {
      v.muted = !soundOn;
      try {
        await v.play();
        return true;
      } catch (e) {
        if (gone) return false;
        if (!v.muted && (e as DOMException)?.name === "NotAllowedError") {
          v.muted = true;
          soundOn = false;
          heroVideoStore.set({ sound: false });
          say("Sound was blocked by the browser — tap the speaker to turn it on.");
          try {
            await v.play();
            return true;
          } catch {
            return false;
          }
        }
        return false;
      }
    };

    /** This device cannot keep the hero smooth: stop on the current frame, keep the poster, no video for the visit. */
    const tire = () => {
      try {
        sessionStorage.setItem(TIRED_KEY, "1");
      } catch {
        /* private mode: this page still stops */
      }
      window.clearInterval(quality);
      for (const v of list) {
        v.muted = true;
        v.pause();
      }
      soundOn = false;
      heroVideoStore.set({ available: false, sound: false });
    };
    const checkQuality = () => {
      const v = list[cur];
      if (!v || v.paused || typeof v.getVideoPlaybackQuality !== "function") return;
      const q = v.getVideoPlaybackQuality();
      const total = q.totalVideoFrames - lastQ.total;
      const dropped = q.droppedVideoFrames - lastQ.dropped;
      lastQ = { total: q.totalVideoFrames, dropped: q.droppedVideoFrames };
      // a fresh counter (a new video) or too few frames to judge
      if (total < 30 || dropped < 0) return;
      badChecks = dropped / total > DROP_LIMIT ? badChecks + 1 : 0;
      if (badChecks >= 2) tire();
    };
    const resetQuality = () => {
      const q = list[cur]?.getVideoPlaybackQuality?.();
      lastQ = q ? { total: q.totalVideoFrames, dropped: q.droppedVideoFrames } : { total: 0, dropped: 0 };
      badChecks = 0;
    };

    /** Video `i` failed: drop it, and keep the hero alive on what is left. */
    const drop = (i: number) => {
      if (failed.has(i)) return;
      failed.add(i);
      const v = list[i]!;
      v.removeAttribute("src");
      v.load();
      if (failed.size >= n) {
        heroVideoStore.set({ available: false, sound: false, count: 1 });
        setBusy(false);
        setPlaying(false);
        return;
      }
      heroVideoStore.set({ count: 1 });
      if (cur === i) {
        const j = otherOf(i);
        give(j);
        show(j);
        if (looking()) void playOne(list[j]!);
      } else if (turning) {
        // the video waiting for its turn broke: the finished one plays again now, not after the ready timeout
        window.clearTimeout(readyWait);
        turning = false;
        const a = list[cur]!;
        a.currentTime = 0;
        if (looking()) void playOne(a);
      }
    };

    /** The real end of the video on screen: the next one takes its turn (or this one plays again when it is alone). */
    const turn = () => {
      if (gone || turning || sliding) return;
      const from = cur;
      const to = otherOf(from);
      const a = list[from]!;
      if (n === 1 || failed.has(to)) {
        a.currentTime = 0;
        if (looking()) void playOne(a);
        return;
      }
      const b = list[to]!;
      give(to);
      turning = true;
      const go = async () => {
        window.clearTimeout(readyWait);
        if (gone || !turning) return;
        b.currentTime = 0;
        // only the incoming video may make sound — the outgoing one is silenced before anything starts
        a.muted = true;
        const ok = await playOne(b);
        if (gone || !turning) return;
        turning = false;
        if (!ok) {
          a.currentTime = 0;
          void playOne(a);
          return;
        }
        setUnder(from);
        show(to);
        resetQuality();
        if (!looking()) b.pause();
        window.clearTimeout(fadeDone);
        fadeDone = window.setTimeout(() => {
          if (gone) return;
          setUnder((u) => (u === from ? null : u));
          if (cur !== from) a.pause();
        }, FADE_MS + 50);
      };
      if (b.readyState >= 3) void go();
      else {
        const ready = () => {
          b.removeEventListener("canplay", ready);
          void go();
        };
        b.addEventListener("canplay", ready);
        readyWait = window.setTimeout(() => {
          b.removeEventListener("canplay", ready);
          turning = false;
          if (gone) return;
          a.currentTime = 0;
          if (looking()) void playOne(a);
        }, READY_TIMEOUT_MS);
      }
    };

    /* ── By hand: drag with the finger, settle with a short slide ─────────────────────────────── */
    // the elements that make up slide i on screen (slide 0 includes the poster image under it)
    const layers = (i: number): HTMLElement[] => (i === 0 && posterImg.current ? [posterImg.current, list[0]!] : [list[i]!]);
    const place = (els: HTMLElement[], x: number, animate: boolean) => {
      for (const e of els) {
        e.style.transition = animate ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.24, 1)` : "none";
        e.style.transform = x === 0 && !animate ? "" : `translate3d(${x}px,0,0)`;
      }
    };
    let peek = -1;
    let raf = 0;
    let pendingDx = 0;
    const width = () => el.getBoundingClientRect().width || window.innerWidth;
    const beginSlide = () => {
      if (n < 2 || failed.size > 0 || !heroVideoStore.get().available) return false;
      // a turn in progress gives way to the hand
      window.clearTimeout(readyWait);
      window.clearTimeout(fadeDone);
      turning = false;
      setUnder(null);
      sliding = true;
      peek = otherOf(cur);
      give(peek);
      const p = list[peek]!;
      p.classList.add("is-peek");
      for (const e of [...layers(cur), ...layers(peek)]) e.style.willChange = "transform";
      return true;
    };
    const drag = (dx: number) => {
      if (!sliding && !beginSlide()) return;
      pendingDx = dx;
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const w = width();
        const x = Math.max(-w, Math.min(w, pendingDx));
        place(layers(cur), x, false);
        place(layers(peek), x < 0 ? x + w : x - w, false);
      });
    };
    const release = (dx: number, vx: number) => {
      if (!sliding) return;
      window.cancelAnimationFrame(raf);
      raf = 0;
      const w = width();
      const from = cur;
      const to = peek;
      const commit = Math.abs(dx) > w * 0.22 || (Math.abs(vx) > 0.45 && Math.sign(vx) === Math.sign(dx));
      const dir = dx < 0 ? -1 : 1;
      if (commit) {
        place(layers(from), dir * w, true);
        place(layers(to), 0, true);
      } else {
        place(layers(from), 0, true);
        place(layers(to), dx < 0 ? w : -w, true);
      }
      window.setTimeout(() => {
        if (gone) return;
        // the video that ends up hidden leaves at once (no opacity fade): were the one on screen still before its first
        // frame, a fading video would show through it over the poster
        const leaving = commit ? list[from]! : list[to]!;
        for (const e of [...layers(from), ...layers(to)]) {
          e.style.transition = e === leaving ? "none" : "";
          e.style.transform = "";
          e.style.willChange = "";
        }
        list[to]!.classList.remove("is-peek");
        sliding = false;
        peek = -1;
        if (commit) switchTo(to, from);
        window.setTimeout(() => {
          if (!gone) leaving.style.transition = "";
        }, 80);
      }, SLIDE_MS + 30);
    };
    /** Make `to` the video on screen at once (after a slide, or a dot): from its start, the other paused and silent. */
    const switchTo = (to: number, from = cur) => {
      if (to === from || failed.has(to)) return;
      give(to);
      const a = list[from]!;
      const b = list[to]!;
      a.muted = true;
      a.pause();
      show(to);
      resetQuality();
      b.currentTime = 0;
      if (looking()) void playOne(b);
      // the one left behind starts from its beginning next time it is shown
      window.setTimeout(() => {
        if (!gone && cur !== from) a.currentTime = 0;
      }, 50);
    };
    /** A dot: a short eased slide in the reading direction, then the switch. */
    const goTo = (to: number) => {
      if (to === cur || sliding || !beginSlide()) return;
      const w = width();
      place(layers(peek), w, false);
      // next frame: both slide left together
      window.requestAnimationFrame(() => release(-w, 0));
    };

    list.forEach((v, i) => {
      on(v, "ended", () => {
        if (cur === i) turn();
      });
      on(v, "timeupdate", () => {
        if (cur !== i || n === 1) return;
        const left = (v.duration || 0) - v.currentTime;
        if (Number.isFinite(left) && left > 0 && left <= PREPARE_S) give(otherOf(i));
      });
      on(v, "error", () => drop(i));
      on(v, "waiting", () => {
        if (cur !== i) return;
        window.clearTimeout(spin);
        spin = window.setTimeout(() => setBusy(true), SPINNER_DELAY_MS);
      });
      on(v, "playing", () => {
        if (cur !== i) return;
        window.clearTimeout(spin);
        setBusy(false);
        setPlaying(true);
      });
    });

    const begin = () => {
      if (started || gone) return;
      started = true;
      const i = cur;
      give(i);
      const v = list[i]!;
      if (resume && resume.index === i && resume.time > 0) {
        const seek = () => {
          if (resume.time < (v.duration || 0) - 0.5) v.currentTime = resume.time;
        };
        if (v.readyState >= 1) seek();
        else v.addEventListener("loadedmetadata", seek, { once: true });
      }
      void playOne(v);
      quality = window.setInterval(checkQuality, QUALITY_EVERY_MS);
    };

    const pauseAll = () => {
      for (const v of list) if (!v.paused) v.pause();
      window.clearTimeout(spin);
      setBusy(false);
    };
    const resumeVisible = () => {
      if (gone || !heroVideoStore.get().available) return;
      if (!looking()) return pauseAll();
      if (!started) return;
      const v = list[cur]!;
      if (v.paused && !v.ended && !failed.has(cur)) {
        resetQuality();
        void playOne(v);
      }
    };

    const toggleSound = async () => {
      const v = list[cur];
      if (!v) return;
      if (soundOn) {
        for (const x of list) x.muted = true;
        soundOn = false;
        heroVideoStore.set({ sound: false });
        return;
      }
      // everything else silent first — never two sounds at once
      list.forEach((x, i) => {
        if (i !== cur) x.muted = true;
      });
      soundOn = true;
      heroVideoStore.set({ sound: true });
      v.muted = false;
      v.volume = 1;
      if (v.paused && v.currentSrc && looking()) {
        try {
          await v.play();
        } catch {
          v.muted = true;
          soundOn = false;
          heroVideoStore.set({ sound: false });
          say("Couldn't turn the sound on. Try again.");
        }
      }
    };

    heroVideoStore.set({ available: true });
    heroVideoStore.register({ toggleSound: () => void toggleSound(), drag, release, goTo });

    // the page has opened (load), then an idle moment — never competing with the first paint
    let loaded = document.readyState === "complete";
    const tryBegin = () => {
      if (loaded && looking()) begin();
    };
    /*
      🔴 THE APP FIRST, THEN THE VIDEO (owner, 2026-12-04: "the pwa now takes more time"). In the installed app every file
      comes from cache, so `load` fires at once and the video's megabytes started downloading and decoding a second into
      the launch — while the app was fetching the member's account, history and feed. Now the video waits START_AFTER_MS
      (longer in the installed app) and then an idle moment; Poster 1 is on screen meanwhile, so nothing looks empty.
    */
    const afterLoad = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      const fire = () => {
        loaded = true;
        tryBegin();
      };
      timer = window.setTimeout(() => {
        if (ric) idle = ric(fire, { timeout: 2000 });
        else fire();
      }, installedApp() ? START_AFTER_MS_APP : START_AFTER_MS);
    };
    if (loaded) {
      loaded = false;
      afterLoad();
    } else window.addEventListener("load", afterLoad, { once: true });

    /*
      🔴 SCROLLED → SILENT AND STILL AT ONCE (owner, 2026-12-04: "make the video to mute and stop playing immediately the
      video is scrolled"): as soon as less than ON_SCREEN_RATIO of the hero is in view it pauses AND its sound goes off
      (the speaker shows muted). Back in view it carries on, muted — sound is the visitor's tap again.
    */
    const io = new IntersectionObserver(
      ([e]) => {
        const was = onScreen;
        onScreen = !!e?.isIntersecting && e.intersectionRatio >= ON_SCREEN_RATIO;
        if (was && !onScreen && soundOn) {
          for (const v of list) v.muted = true;
          soundOn = false;
          heroVideoStore.set({ sound: false });
        }
        if (!started) tryBegin();
        else resumeVisible();
      },
      { threshold: [0, ON_SCREEN_RATIO, 1] },
    );
    io.observe(el);
    const onVis = () => (started ? resumeVisible() : tryBegin());
    document.addEventListener("visibilitychange", onVis);

    return () => {
      gone = true;
      const v = list[cur];
      if (started && v) memory = { key, index: cur, time: v.currentTime || 0 };
      window.removeEventListener("load", afterLoad);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      window.clearTimeout(spin);
      window.clearTimeout(readyWait);
      window.clearTimeout(fadeDone);
      window.clearInterval(quality);
      window.cancelAnimationFrame(raf);
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      for (const off of offs) off();
      for (const x of list) {
        x.muted = true;
        x.pause();
      }
      heroVideoStore.register(null);
      heroVideoStore.set({ available: false, sound: false, note: "", count: 0, index: 0 });
    };
    // the slides are fixed for a page's life (baked into its HTML); `key` stands for them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div
      ref={box}
      role={fill ? undefined : "region"}
      aria-roledescription={fill ? undefined : "video slideshow"}
      aria-label={fill ? undefined : label}
      className={cn("fz-hv isolate overflow-hidden", fill ? "absolute inset-0" : "relative touch-pan-y bg-[#0d0a1f]", className)}
      style={fill ? undefined : { aspectRatio: String(ratio ?? 16 / 9) }}
    >
      {/*
        Poster 1 as a plain image UNDER the videos (measured 2026-12-04, slow 4G + 4× CPU): as a <video poster> it was
        fetched by ~750 ms yet painted only at 1.1–1.8 s. A video with no poster is see-through until its first frame, so
        the picture hands over to the video with no gap.
      */}
      {slides[0]?.poster ? (
        // eslint-disable-next-line @next/next/no-img-element -- a fixed, already-sized poster; the optimiser would add a hop
        <img
          ref={posterImg}
          src={slides[0].poster}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
          draggable={false}
          className="fz-hv__v is-poster"
          width={slides[0].width || undefined}
          height={slides[0].height || undefined}
        />
      ) : null}
      {slides.map((s, i) => (
        <video
          key={s.video}
          // only remembered here — muting is the effect's job: this callback runs on every render, and muting in it
          // silenced the video the visitor had just unmuted (measured 2026-12-04)
          ref={(v) => {
            vids.current[i] = v;
          }}
          className={cn("fz-hv__v", i === active && "is-on", i === under && i !== active && "is-under")}
          muted
          playsInline
          preload="none"
          disablePictureInPicture
          disableRemotePlayback
          aria-hidden="true"
          tabIndex={-1}
          width={s.width || undefined}
          height={s.height || undefined}
        />
      ))}
      {/* the background hero's shade: darker at the top for the header, deepening to violet under the words, into the page */}
      {fill ? <i aria-hidden className="fz-hv__shade" /> : null}
      {overlay ? <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] flex items-start justify-between gap-2 p-3 [&>*]:pointer-events-auto">{overlay}</div> : null}
      {controls ? <div className="absolute bottom-10 right-3 z-[2] lg:bottom-3">{controls}</div> : null}
      {busy && playing && !fill ? <Loader2 aria-hidden className="absolute bottom-11 left-3 z-[2] h-5 w-5 animate-spin text-white/90 motion-reduce:animate-none lg:bottom-4" /> : null}
    </div>
  );
}
