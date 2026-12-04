"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";

import type { HeroVideoSlide } from "@/lib/hero-video/model";
import { cn } from "@/lib/utils";

import { heroPool } from "./pool";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE HERO VIDEO — landing, /downloads and the Frenz AI hero
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-12-04 (after seeing it live): "the first video in hero takes longer to start playing … it should be the
 * first to load after landing then the bottom NAVs … it shouldn't show purple when it hasn't loaded, it should show the
 * video cover just like feed videos does … when I navigate out … and return the hero start from afresh".
 *
 * So the hero is written into the page's OWN HTML — not mounted by a script:
 *   · Poster 1, a plain <img> (preloaded high in <head>): the very first picture, never the purple ground;
 *   · Video 1, `muted playsinline` — WITHOUT its file. (React does not write `muted` into HTML, so this markup is a string.)
 * 🔴 The file is attached the moment the page is interactive (this component's first effect — no `load`, no idle, no
 * timer), and it plays at once. 2026-12-04, the same day: with the file in the HTML (autoplay) the 4.4 MB video
 * downloaded alongside the app's own scripts — on a phone's data, in the installed app after a deploy, the app came alive
 * seconds late: "other buttons freeze after landing … navigations freeze and the video features don't load". The app's
 * code first, the video the instant after; the poster shows meanwhile. Reduce Motion, Data Saver, 2G, low memory and a
 * device found too slow this visit never get the file (Poster 1 stays).
 * Everything else — the turns, Video 2, the swipe, the sound, the scroll pause, the dropped-frame guard — is the engine
 * (hero-video-engine.ts), its own chunk fetched after the page has opened. Leaving the page keeps the videos (pool.ts);
 * coming back writes only the poster and the engine puts the kept videos back — no reload, no restart.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** No video here: Reduce Motion, Data Saver, 2G, a low-memory device, or one already found too slow this visit. */
function noVideoHere(): boolean {
  const n = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string }; deviceMemory?: number };
  const c = n.connection;
  let tired = false;
  try {
    tired = sessionStorage.getItem("frenz:hero-video-tired") === "1";
  } catch {
    /* private mode */
  }
  return (
    !!c?.saveData ||
    c?.effectiveType === "2g" ||
    c?.effectiveType === "slow-2g" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    (typeof n.deviceMemory === "number" && n.deviceMemory < 2) ||
    (n.hardwareConcurrency || 4) <= 2 ||
    tired
  );
}

function stageHtml(slides: HeroVideoSlide[], withVideo: boolean): string {
  const s = slides[0]!;
  const size = (o: HeroVideoSlide) => (o.width && o.height ? ` width="${o.width}" height="${o.height}"` : "");
  const img = `<img class="fz-hv__v is-poster" src="${esc(s.poster)}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" draggable="false"${size(s)}>`;
  if (!withVideo) return img;
  const video = `<video class="fz-hv__v is-on" data-src="${esc(s.video)}" muted playsinline webkit-playsinline preload="none" disablepictureinpicture disableremoteplayback aria-hidden="true" tabindex="-1"${size(s)}></video>`;
  return `${img}${video}`;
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
  /** Fill the parent: the landing / Download hero draws the video across the top of the page (inside hero-fx.tsx). */
  fill?: boolean;
  className?: string;
  /** Anything drawn over the top of the video (the Frenz AI page's pills). */
  overlay?: ReactNode;
  /** The control pill, over the video's lower right (the Frenz AI hero). */
  controls?: ReactNode;
  label?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const key = slides.map((s) => s.video).join("|");
  // decided once per mount: coming back to a hero whose videos are kept writes only the poster (no second download)
  const [html] = useState(() => stageHtml(slides, !(typeof window !== "undefined" && heroPool.has(key))));

  // Poster 1 is the largest thing on the first screen — hoisted into <head> as a high-priority preload (LCP)
  if (slides[0]?.poster) preload(slides[0].poster, { as: "image", fetchPriority: "high" });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let detach: (() => void) | null = null;
    let gone = false;
    // the instant the page is interactive: Video 1 gets its file and plays (muted) — before the engine's chunk arrives
    const first = el.querySelector<HTMLVideoElement>(".fz-hv__stage video[data-src]");
    if (first && !first.getAttribute("src")) {
      if (noVideoHere()) first.setAttribute("data-still", "1");
      else {
        first.muted = true;
        first.defaultMuted = true;
        first.preload = "auto";
        first.src = first.getAttribute("data-src")!;
        void first.play().catch(() => undefined);
      }
    }
    void import("./hero-video-engine").then(({ attachHeroEngine }) => {
      if (!gone) detach = attachHeroEngine(el, slides, { fill });
    });
    return () => {
      gone = true;
      detach?.();
    };
    // the slides are fixed for a page's life (baked into its HTML); `key` stands for them
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fill]);

  return (
    <div
      ref={box}
      role={fill ? undefined : "region"}
      aria-roledescription={fill ? undefined : "video slideshow"}
      aria-label={fill ? undefined : label}
      className={cn("fz-hv isolate overflow-hidden", fill ? "absolute inset-0" : "relative touch-pan-y bg-[#0d0a1f]", className)}
      style={fill ? undefined : { aspectRatio: String(ratio ?? 16 / 9) }}
    >
      {/* Poster 1 + Video 1, written into the HTML (see above) — React never touches what is inside */}
      <div className="fz-hv__stage absolute inset-0" dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />
      {/* the background hero's shade: darker at the top for the header, deepening to violet under the words, into the page */}
      {fill ? <i aria-hidden className="fz-hv__shade" /> : null}
      {overlay ? <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] flex items-start justify-between gap-2 p-3 [&>*]:pointer-events-auto">{overlay}</div> : null}
      {controls ? <div className="absolute bottom-10 right-3 z-[2] lg:bottom-3">{controls}</div> : null}
    </div>
  );
}
