import type { HeroVideoSlide } from "@/lib/hero-video/model";

import { installOneAudible } from "@/lib/media/one-audible";

import { heroVideoStore } from "./hero-video-store";
import { makeImageClip } from "./image-clip";
import { heroKey, heroLive, heroPool } from "./pool";
import { attachSwipe } from "./use-hero-swipe";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE HERO VIDEO ENGINE — what happens after Video 1 is already playing
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * hero-video-show.tsx writes Poster 1 and Video 1 into the page's own HTML, muted and autoplaying, so the video loads
 * first — before any script, the bottom nav or anything else (owner, 2026-12-04: "it should be the first to load after
 * landing then the bottom NAVs"). This module (its own small chunk, fetched after the page has opened) only does the
 * rest: the turns, the swipe, the sound, the scroll pause, the dropped-frame guard — and keeping the videos when the
 * visitor leaves (heroPool), so coming back carries on from the same frame with nothing reloaded (owner: "when I navigate
 * out … and return the hero start from afresh to load which is very bad").
 *
 * Turns: on the real `ended` event, a 700 ms cross-fade over the finished frame. Video 2 gets its file PREPARE_S before
 * Video 1 ends (or the moment a finger starts sliding to it). Sound: muted on load; only the video on screen is ever
 * audible; scrolled away (< 75 % in view) = paused AND muted at once. Low-end devices: dropped frames above 18 % twice in
 * a row stop the video for the visit (sessionStorage); 2G / Data Saver / Reduce Motion / low memory never start one (the
 * page's own inline guard already removed Video 1's file — `data-still`).
 */

const PREPARE_S = 5;
const FADE_MS = 700;
const SLIDE_MS = 360;
const READY_TIMEOUT_MS = 8000;
const DROP_LIMIT = 0.18;
const QUALITY_EVERY_MS = 3000;
export const TIRED_KEY = "frenz:hero-video-tired";
/*
  🔴 TAP TO PAUSE, AND IT STAYS PAUSED (owner, 2026-12-10: "make users able to pause the hero video by tapping on it, and it
  stays paused until a new refresh and a cleared previous cache"). A tap on the hero pauses it and shows a play button in the
  middle; the choice is kept on this device (localStorage) — every later visit opens with the video paused on its first
  frame — until the visitor taps play again or clears the site's data. The page's inline guard reads the same key, so a
  paused hero never even starts (hero-video-show.tsx).
*/
export const PAUSED_KEY = "frenz:hero-video-paused";
/** Less of the hero than this in view = scrolled away: paused and muted at once. */
const ON_SCREEN_RATIO = 0.75;

export interface EngineOptions {
  /** the background hero (landing / Download): its swipe surface is in the page (hero-swipe.tsx) */
  fill: boolean;
}

/** Take over the hero in `root` (its `.fz-hv__stage` holds Poster 1 and Video 1). Returns the detach. */
export function attachHeroEngine(root: HTMLElement, slides: HeroVideoSlide[], opts: EngineOptions): () => void {
  const stage = root.querySelector<HTMLElement>(".fz-hv__stage");
  const n = slides.length;
  if (!stage || n === 0) return () => undefined;
  const key = heroKey(slides);
  const poster = stage.querySelector<HTMLImageElement>("img.is-poster");

  // ── the videos: the ones kept from the last visit to this hero, or the one the HTML wrote (+ Video 2, made later) ──
  const kept = heroPool.get(key);
  heroPool.delete(key);
  const list: HTMLVideoElement[] = [];
  if (kept) {
    for (const old of stage.querySelectorAll("video")) old.remove();
    for (const v of kept.videos) stage.appendChild(v);
    list.push(...kept.videos);
  } else {
    // the HTML's Video 1 — or none, when this page was drawn while the same hero was live on the page being left and its
    // videos did not reach the pool after all: then Video 1 is made here (videoAt) and given its file below
    const first = stage.querySelector("video");
    if (first) list.push(first);
  }
  const still = !!list[0]?.hasAttribute("data-still") || tiredThisVisit() || (!list[0] && quietDevice());
  for (const v of list) {
    v.muted = true;
    v.defaultMuted = true;
  }
  // every video carries its own cover as its poster: paused on load (tap to pause is kept on the device), a phone never
  // draws a frame of a video that was not started, and the video sits above Poster 1 (owner 2026-12-11: "blank dark blue")
  list.forEach((v, i) => {
    const s = slides[i];
    if (v && s && s.kind !== "image" && s.poster && !v.getAttribute("poster")) v.poster = s.poster;
  });
  let soundOn = false;
  let cur = kept ? kept.index : 0;
  heroVideoStore.set({ sound: false, note: "", count: n, index: cur, picture: slides[cur]?.kind === "image" });
  if (still) {
    // Poster 1 only — nothing downloaded, no speaker
    const v0 = list[0];
    if (v0) {
      v0.removeAttribute("autoplay");
      if (v0.getAttribute("src")) {
        v0.removeAttribute("src");
        v0.load();
      }
    }
    return () => heroVideoStore.set({ available: false, count: 0, index: 0, picture: false });
  }
  heroLive.add(key);

  /** Slide i's element, made on first need (only Slide 1 is ever in the HTML). A picture slide is an image clip. */
  const videoAt = (i: number): HTMLVideoElement => {
    let v = list[i];
    if (!v && slides[i]?.kind === "image") {
      v = makeImageClip(slides[i]!.duration);
      v.className = "fz-hv__v";
      v.setAttribute("aria-hidden", "true");
      stage.appendChild(v);
      list[i] = v;
      wire(v, i);
    }
    if (!v) {
      v = document.createElement("video");
      v.className = "fz-hv__v";
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.preload = "none";
      v.disablePictureInPicture = true;
      v.setAttribute("disableremoteplayback", "");
      v.setAttribute("aria-hidden", "true");
      v.tabIndex = -1;
      stage.appendChild(v);
      list[i] = v;
      wire(v, i);
    }
    return v;
  };

  const failed = new Set<number>();
  let gone = false;
  let onScreen = true;
  let turning = false;
  let sliding = false;
  let readyWait = 0;
  let fadeDone = 0;
  let quality = 0;
  let badChecks = 0;
  let lastQ = { total: 0, dropped: 0 };
  let raf = 0;
  let pendingDx = 0;
  let peek = -1;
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
  let held = heldByVisitor();
  const looking = () => onScreen && !document.hidden && !held;
  const otherOf = (i: number) => (i + 1) % n;

  /** The play mark follows the slide: a picture never shows one (set once the mark exists, below). */
  let redrawMark = () => {};
  /** The classes the CSS follows: the one on screen on top; the one that just finished held under it for the fade. */
  const show = (i: number, under: number | null = null) => {
    cur = i;
    list.forEach((v, j) => {
      if (!v) return;
      v.classList.toggle("is-on", j === i);
      v.classList.toggle("is-under", j === under && j !== i);
    });
    heroVideoStore.set({ index: i, picture: slides[i]?.kind === "image" });
    redrawMark();
  };
  show(cur);

  /** Give slide i its file (once). Its poster first, so a turn before its first frame shows a picture, never black. */
  const give = (i: number) => {
    if (failed.has(i)) return;
    const v = videoAt(i);
    if (v.getAttribute("src")) return;
    const s = slides[i]!;
    if (s.kind === "image") {
      // a picture slide: its picture is its file
      v.src = s.poster;
      return;
    }
    if (!v.poster) v.poster = s.poster;
    v.preload = "auto";
    v.src = s.video;
    v.load();
  };

  const playOne = async (v: HTMLVideoElement): Promise<boolean> => {
    // paused by the visitor: nothing starts until they tap play
    if (held) {
      v.pause();
      return false;
    }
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

  const tire = () => {
    try {
      sessionStorage.setItem(TIRED_KEY, "1");
    } catch {
      /* private mode: this page still stops */
    }
    window.clearInterval(quality);
    for (const v of list) {
      if (!v) continue;
      v.muted = true;
      v.pause();
    }
    soundOn = false;
    heroVideoStore.set({ available: false, sound: false });
  };
  const resetQuality = () => {
    const q = list[cur]?.getVideoPlaybackQuality?.();
    lastQ = q ? { total: q.totalVideoFrames, dropped: q.droppedVideoFrames } : { total: 0, dropped: 0 };
    badChecks = 0;
  };
  const checkQuality = () => {
    const v = list[cur];
    if (!v || v.paused || typeof v.getVideoPlaybackQuality !== "function") return;
    const q = v.getVideoPlaybackQuality();
    const total = q.totalVideoFrames - lastQ.total;
    const dropped = q.droppedVideoFrames - lastQ.dropped;
    lastQ = { total: q.totalVideoFrames, dropped: q.droppedVideoFrames };
    if (total < 30 || dropped < 0) return;
    badChecks = dropped / total > DROP_LIMIT ? badChecks + 1 : 0;
    if (badChecks >= 2) tire();
  };

  const drop = (i: number) => {
    if (failed.has(i)) return;
    failed.add(i);
    const v = list[i];
    if (v) {
      v.removeAttribute("src");
      v.load();
    }
    if (failed.size >= n) {
      heroVideoStore.set({ available: false, sound: false, count: 1 });
      return;
    }
    heroVideoStore.set({ count: 1 });
    if (cur === i) {
      const j = otherOf(i);
      give(j);
      show(j);
      if (looking()) void playOne(videoAt(j));
    } else if (turning) {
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
    give(to);
    const b = videoAt(to);
    turning = true;
    const go = async () => {
      window.clearTimeout(readyWait);
      if (gone || !turning) return;
      b.currentTime = 0;
      a.muted = true;
      const ok = await playOne(b);
      if (gone || !turning) return;
      turning = false;
      if (!ok) {
        a.currentTime = 0;
        void playOne(a);
        return;
      }
      show(to, from);
      resetQuality();
      if (!looking()) b.pause();
      window.clearTimeout(fadeDone);
      fadeDone = window.setTimeout(() => {
        if (gone) return;
        a.classList.remove("is-under");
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

  function wire(v: HTMLVideoElement, i: number) {
    on(v, "ended", () => {
      if (cur === i) turn();
    });
    on(v, "timeupdate", () => {
      if (cur !== i || n === 1) return;
      const left = (v.duration || 0) - v.currentTime;
      if (Number.isFinite(left) && left > 0 && left <= PREPARE_S) give(otherOf(i));
    });
    on(v, "error", () => drop(i));
    // another sound took over (an ad with sound — lib/media/one-audible.ts): the speaker shows muted
    on(v, "volumechange", () => {
      if (cur === i && v.muted && soundOn) {
        soundOn = false;
        heroVideoStore.set({ sound: false });
      }
    });
  }
  list.forEach((v, i) => v && wire(v, i));

  /* ── by hand: drag with the finger, settle with a short slide ── */
  const layers = (i: number): HTMLElement[] => (i === 0 && poster ? [poster, videoAt(0)] : [videoAt(i)]);
  const place = (els: HTMLElement[], x: number, animate: boolean) => {
    for (const e of els) {
      e.style.transition = animate ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 0.8, 0.24, 1)` : "none";
      e.style.transform = x === 0 && !animate ? "" : `translate3d(${x}px,0,0)`;
    }
  };
  const width = () => root.getBoundingClientRect().width || window.innerWidth;
  const beginSlide = () => {
    if (n < 2 || failed.size > 0 || !heroVideoStore.get().available) return false;
    window.clearTimeout(readyWait);
    window.clearTimeout(fadeDone);
    turning = false;
    for (const v of list) v?.classList.remove("is-under");
    sliding = true;
    peek = otherOf(cur);
    give(peek);
    videoAt(peek).classList.add("is-peek");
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
  const switchTo = (to: number, from: number) => {
    if (to === from || failed.has(to)) return;
    give(to);
    const a = list[from]!;
    const b = videoAt(to);
    a.muted = true;
    a.pause();
    show(to);
    resetQuality();
    b.currentTime = 0;
    if (looking()) void playOne(b);
    window.setTimeout(() => {
      if (!gone && cur !== from) a.currentTime = 0;
    }, 50);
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
      // the video that ends up hidden leaves at once (no opacity fade) — never a fading video over the poster
      const leaving = commit ? list[from]! : videoAt(to);
      for (const e of [...layers(from), ...layers(to)]) {
        e.style.transition = e === leaving ? "none" : "";
        e.style.transform = "";
        e.style.willChange = "";
      }
      videoAt(to).classList.remove("is-peek");
      sliding = false;
      peek = -1;
      if (commit) switchTo(to, from);
      window.setTimeout(() => {
        if (!gone) leaving.style.transition = "";
      }, 80);
    }, SLIDE_MS + 30);
  };
  const goTo = (to: number) => {
    if (to === cur || sliding || !beginSlide()) return;
    const w = width();
    place(layers(peek), w, false);
    window.requestAnimationFrame(() => release(-w, 0));
  };

  const pauseAll = () => {
    for (const v of list) if (v && !v.paused) v.pause();
  };
  const resumeVisible = () => {
    if (gone || !heroVideoStore.get().available) return;
    if (!looking()) return pauseAll();
    const v = list[cur];
    if (v && v.paused && !v.ended && !failed.has(cur) && v.getAttribute("src")) {
      resetQuality();
      void playOne(v);
    }
  };

  const toggleSound = async () => {
    const v = list[cur];
    if (!v) return;
    if (soundOn) {
      for (const x of list) if (x) x.muted = true;
      soundOn = false;
      heroVideoStore.set({ sound: false });
      return;
    }
    list.forEach((x, i) => {
      if (x && i !== cur) x.muted = true;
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

  // the play button in the middle while paused — drawn by the engine over the stage (the stage takes no pointer: the tap
  // lands on the swipe surface above it, which calls togglePause)
  const playMark = document.createElement("span");
  playMark.className = "fz-hv__play";
  playMark.setAttribute("aria-hidden", "true");
  playMark.style.cssText =
    "position:absolute;left:50%;top:50%;z-index:3;display:none;width:64px;height:64px;margin:-32px 0 0 -32px;border-radius:9999px;background:rgba(0,0,0,.42);align-items:center;justify-content:center;pointer-events:none";
  playMark.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="#fff" style="margin-left:3px"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z"/></svg>';
  stage.appendChild(playMark);
  // a PICTURE has no play or pause (owner, 2026-12-13: "pictures shouldn't be showing pause and play"): no mark on it,
  // and a tap on it does nothing
  const isPicture = () => slides[cur]?.kind === "image";
  const drawHeld = () => {
    playMark.style.display = held && !isPicture() ? "flex" : "none";
    heroVideoStore.set({ paused: held });
  };
  redrawMark = drawHeld;
  const togglePause = () => {
    if (isPicture()) return;
    held = !held;
    try {
      if (held) localStorage.setItem(PAUSED_KEY, "1");
      else localStorage.removeItem(PAUSED_KEY);
    } catch {
      /* private mode: paused for this page only */
    }
    drawHeld();
    if (held) {
      pauseAll();
      return;
    }
    const v = list[cur];
    if (v && !v.getAttribute("src")) give(cur);
    resumeVisible();
  };

  installOneAudible();
  heroVideoStore.set({ available: true });
  heroVideoStore.register({ toggleSound: () => void toggleSound(), drag, release, goTo, togglePause });
  drawHeld();
  if (held) pauseAll();

  // the video on screen plays now — Video 1 from the HTML usually already is; a kept one carries on from its frame
  if (!list[cur]?.getAttribute("src")) give(cur);
  void playOne(videoAt(cur));
  resetQuality();
  quality = window.setInterval(checkQuality, QUALITY_EVERY_MS);

  /* scrolled away (< 75 % in view) = paused AND muted at once; back = carries on, muted */
  const io = new IntersectionObserver(
    ([e]) => {
      const was = onScreen;
      onScreen = !!e?.isIntersecting && e.intersectionRatio >= ON_SCREEN_RATIO;
      if (was && !onScreen && soundOn) {
        for (const v of list) if (v) v.muted = true;
        soundOn = false;
        heroVideoStore.set({ sound: false });
      }
      resumeVisible();
    },
    { threshold: [0, ON_SCREEN_RATIO, 1] },
  );
  io.observe(root);
  const onVis = () => resumeVisible();
  document.addEventListener("visibilitychange", onVis);
  const unswipe = opts.fill ? null : attachSwipe(root);

  return () => {
    gone = true;
    window.clearTimeout(readyWait);
    window.clearTimeout(fadeDone);
    window.clearInterval(quality);
    window.cancelAnimationFrame(raf);
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    unswipe?.();
    playMark.remove();
    for (const off of offs) off();
    // kept for the way back: paused, silent, out of the page — with what they have downloaded
    const keep = list.filter((v): v is HTMLVideoElement => !!v && failed.size === 0);
    for (const v of list) {
      if (!v) continue;
      v.muted = true;
      v.pause();
      v.classList.remove("is-under", "is-peek");
      v.style.transform = "";
      v.style.transition = "";
      v.remove();
    }
    if (keep.length === list.length && keep.length > 0) heroPool.set(key, { videos: keep, index: cur });
    heroLive.delete(key);
    heroVideoStore.register(null);
    heroVideoStore.set({ available: false, sound: false, note: "", count: 0, index: 0, picture: false });
  };
}

/** The page's inline guard, for a Video 1 made here rather than in the HTML: Reduce Motion, Data Saver, 2G, low memory. */
function quietDevice(): boolean {
  try {
    const n = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
    const c = n.connection ?? {};
    return (
      !!c.saveData ||
      c.effectiveType === "2g" ||
      c.effectiveType === "slow-2g" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      (!!n.deviceMemory && n.deviceMemory < 2) ||
      (n.hardwareConcurrency || 4) <= 2
    );
  } catch {
    return false;
  }
}

function heldByVisitor(): boolean {
  try {
    return localStorage.getItem(PAUSED_KEY) === "1";
  } catch {
    return false;
  }
}

function tiredThisVisit(): boolean {
  try {
    return sessionStorage.getItem(TIRED_KEY) === "1";
  } catch {
    return false;
  }
}
