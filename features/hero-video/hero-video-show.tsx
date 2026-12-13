"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { preload } from "react-dom";

import type { HeroVideoSlide } from "@/lib/hero-video/model";
import { cn } from "@/lib/utils";

import { heroKey, heroLive, heroPool } from "./pool";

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
 *   · Video 1, `muted autoplay playsinline preload="auto"` with its file: the browser starts it while the HTML is still
 *     arriving — before any script, the bottom nav or anything else. (React does not write `muted` into HTML, and an
 *     unmuted video may not autoplay, so this markup is a string.) It is see-through until its first frame, over the
 *     poster, so the picture hands over with no gap;
 *   · a tiny inline guard right after it: Reduce Motion, Data Saver, 2G, a low-memory device or one already found too
 *     slow this visit → the file is taken off before it loads (Poster 1 stays) and the video is marked `data-still`.
 * Everything else — the turns, Video 2, the swipe, the sound, the scroll pause, the dropped-frame guard — is the engine
 * (hero-video-engine.ts), its own chunk fetched after the page has opened. Leaving the page keeps the videos (pool.ts);
 * coming back writes only the poster and the engine puts the kept videos back — no reload, no restart.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The guard, inline right after Video 1 — runs while the HTML is parsed (a client render does not run it: the engine checks). */
/*
  POSTER FIRST, THEN VIDEO 1 (2026-12-13, measured on the live landing: LCP 5.5 s — the poster IS the LCP element and
  Video 1, a multi-MB file, was downloading beside it from the first byte). Video 1 now waits for its poster to finish
  (or 1.2 s at most), then starts at once: still the first thing loaded after the page, never competing with the
  picture the visitor sees first. The guard also keeps the file off entirely for Reduce Motion, Data Saver, 2G, low
  memory or a device already found too slow.
*/
const GUARD = `(function(){try{var v=document.currentScript.previousElementSibling;var n=navigator,c=n.connection||{};var s=c.saveData||c.effectiveType==="2g"||c.effectiveType==="slow-2g"||matchMedia("(prefers-reduced-motion: reduce)").matches||(n.deviceMemory&&n.deviceMemory<2)||(n.hardwareConcurrency||4)<=2;try{s=s||sessionStorage.getItem("frenz:hero-video-tired")==="1"}catch(e){}if(s){v.removeAttribute("autoplay");v.removeAttribute("src");v.setAttribute("data-still","1");v.load();return}var held=false;try{if(localStorage.getItem("frenz:hero-video-paused")==="1"){held=true;v.removeAttribute("autoplay");v.autoplay=false}}catch(e){}var go=function(){if(v.getAttribute("src")||v.hasAttribute("data-still"))return;v.setAttribute("src",v.getAttribute("data-src"));v.preload="auto";v.load();if(!held){var r=v.play();r&&r.catch&&r.catch(function(){})}};var p=v.parentNode&&v.parentNode.querySelector("img.is-poster");if(!p||p.complete){go()}else{p.addEventListener("load",go,{once:true});p.addEventListener("error",go,{once:true});setTimeout(go,1200)}}catch(e){}})()`;

function stageHtml(slides: HeroVideoSlide[], withVideo: boolean): string {
  const s = slides[0]!;
  const size = (o: HeroVideoSlide) => (o.width && o.height ? ` width="${o.width}" height="${o.height}"` : "");
  // the instant placeholder (a ~1 kB blurred poster, data URL) under the poster — never the purple ground
  const blur = s.blur && /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(s.blur) ? `<div class="fz-hv__blur" style="background-image:url(${s.blur})"></div>` : "";
  const img = `${blur}<img class="fz-hv__v is-poster" src="${esc(s.poster)}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" draggable="false"${size(s)}>`;
  // a picture slide first (owner, 2026-12-11: two pictures and two videos): the picture IS its poster — no <video> at all
  if (!withVideo || s.kind === "image") return img;
  // its own cover as its poster (owner 2026-12-11: paused + reload showed "blank dark blue"): a video that is never
  // started draws no frame on a phone, and it sits ABOVE Poster 1 — with the poster attribute it shows the same picture
  const video = `<video class="fz-hv__v is-on" data-src="${esc(s.video)}" poster="${esc(s.poster)}" muted autoplay playsinline webkit-playsinline preload="none" disablepictureinpicture disableremoteplayback aria-hidden="true" tabindex="-1"${size(s)}></video>`;
  return `${img}${video}<script>${GUARD}</script>`;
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
  /** 1–4 playable slides (videos and pictures) (lib/hero-video/model.ts publicHeroVideos). */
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
  const key = heroKey(slides);
  // decided once per mount: a hero whose videos are kept — or still playing on the page being left (a tap from the landing
  // or /downloads to the Frenz AI page) — writes only the poster: no second download, the engine brings the same videos
  const [html] = useState(() => stageHtml(slides, !(typeof window !== "undefined" && (heroPool.has(key) || heroLive.has(key)))));

  // Poster 1 is the largest thing on the first screen — hoisted into <head> as a high-priority preload (LCP)
  if (slides[0]?.poster) preload(slides[0].poster, { as: "image", fetchPriority: "high" });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let detach: (() => void) | null = null;
    let gone = false;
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
