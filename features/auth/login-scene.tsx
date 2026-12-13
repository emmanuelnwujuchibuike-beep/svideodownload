"use client";

import { Download, Image as ImageIcon, MessageCircle, MessageSquareHeart, Music2, PenTool, Play, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import logoDay from "@/features/auth/scene/logo-day.webp";
import logoNight from "@/features/auth/scene/logo-night.webp";
import sceneDay from "@/features/auth/scene/scene-day.webp";
import sceneNight from "@/features/auth/scene/scene-night.webp";

/*
  The sign-in page's scene (owner, 2026-12-12): "a realistic office lamp on a table with a window at the background …
  one Frenzsave logo in 3D that rotates slowly … medias icons and chatting [bubbles] coming in to the lamp table —
  downloading, chatting and creating". The room and the logo rendered in Blender (scripts/art/login-scene.py).

  How it stays light:
  - The room is ONE still picture per theme, a CSS background — only the day OR the night one loads.
  - The logo turns in a small looping video that covers ONLY the square around it (LOGO_BOX, from the render). The room
    is rendered WITHOUT the logo; the square shows the loop's first frame at once, so the page paints complete before
    the video exists; the video is fetched after load, in the visitor's theme only, and
    never with reduced motion.
  - The flying things are seven flat, premium chips — a line icon on a soft tile (owner: "shouldn't be 3D, it should be
    normal but premium") — moved by CSS transform and opacity alone (the compositor), each arriving at the logo's
    plinth and fading into it. Nothing runs a script per frame.
*/

/** The logo's square in the picture (0..1 of its width and height, from the top-left), and where its plinth stands. */
export const LOGO_BOX = { left: 0.29714, top: 1 - 0.75885, width: 0.70286 - 0.29714, height: 0.75885 - 0.57627 };
const LAND = { x: 0.5, y: 0.405 };

const SPIN_VERSION = 1;

/** Where each one sets off from (fractions of the scene, relative to the plinth — all from above or beside it, never through the headline below), and its timing. */
const FLYERS: readonly { Icon: LucideIcon; label: string; sx: number; sy: number; dur: number; delay: number; tone: "blue" | "violet" }[] = [
  // downloading
  { Icon: Download, label: "download", sx: -0.42, sy: -0.3, dur: 7.4, delay: 0, tone: "blue" },
  { Icon: Play, label: "play", sx: 0.42, sy: -0.06, dur: 7.8, delay: 2.4, tone: "violet" },
  // chatting
  { Icon: MessageCircle, label: "chat", sx: 0.44, sy: -0.24, dur: 8.2, delay: 1.1, tone: "violet" },
  { Icon: MessageSquareHeart, label: "chat2", sx: -0.18, sy: -0.36, dur: 8, delay: 4.6, tone: "blue" },
  // creating
  { Icon: ImageIcon, label: "photo", sx: -0.44, sy: -0.04, dur: 8.6, delay: 3.3, tone: "blue" },
  { Icon: Music2, label: "music", sx: 0.26, sy: -0.38, dur: 7.2, delay: 5.5, tone: "violet" },
  { Icon: PenTool, label: "create", sx: -0.3, sy: -0.2, dur: 8.4, delay: 6.4, tone: "violet" },
];

const CSS = `
.lg-fly{position:absolute;left:${LAND.x * 100}%;top:${LAND.y * 100}%;width:0;height:0;animation:lg-x var(--d) cubic-bezier(.55,0,.75,.4) var(--w) infinite both}
.lg-fly>i{position:absolute;display:flex;align-items:center;justify-content:center;width:min(11.5cqw,56px);aspect-ratio:1;translate:-50% -50%;border-radius:30%;animation:lg-y var(--d) cubic-bezier(.2,.55,.4,1) var(--w) infinite both,lg-in var(--d) linear var(--w) infinite both}
.lg-fly>i>svg{width:46%;height:46%;stroke-width:1.9}
@keyframes lg-x{from{transform:translateX(var(--sx))}to{transform:translateX(0)}}
@keyframes lg-y{from{transform:translateY(var(--sy)) rotate(var(--r)) scale(1)}to{transform:translateY(0) rotate(0deg) scale(.45)}}
@keyframes lg-in{0%{opacity:0}10%{opacity:1}62%{opacity:1}88%,100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.lg-fly{display:none}}
`;

/** The scene box: the full picture at its own shape (9:20). The parent decides how big it is and what it crops. */
export function LoginScene({ className, style }: { className?: string; style?: CSSProperties }) {
  const [spin, setSpin] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  // the turning logo, after the page has loaded, in this visitor's theme, and only if they allow motion
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pick = () => setSpin(`/media/login/spin-${document.documentElement.classList.contains("dark") ? "night" : "day"}.mp4?v=${SPIN_VERSION}`);
    const start = () => ("requestIdleCallback" in window ? window.requestIdleCallback(pick, { timeout: 2500 }) : setTimeout(pick, 1200));
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    // a theme switch swaps the loop to the matching light
    const mo = new MutationObserver(() => setSpin((s) => (s ? `/media/login/spin-${document.documentElement.classList.contains("dark") ? "night" : "day"}.mp4?v=${SPIN_VERSION}` : s)));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  return (
    <div
      aria-hidden
      className={`pointer-events-none relative aspect-[9/20] overflow-hidden [container-type:inline-size] bg-[image:var(--lg-day)] bg-cover bg-top dark:bg-[image:var(--lg-night)] ${className ?? ""}`}
      style={{ "--lg-day": `url(${sceneDay.src})`, "--lg-night": `url(${sceneNight.src})`, "--lg-logo-day": `url(${logoDay.src})`, "--lg-logo-night": `url(${logoNight.src})`, ...style } as CSSProperties}
    >
      <style href="lg-scene" precedence="default">
        {CSS}
      </style>
      {/*
        THE LOGO lives ONLY in its square (owner 2026-12-12: "a few edges that feel the logo is double" — the room's still
        logo used to peek out from under the turning one). The room is rendered without it; the square shows the loop's
        first frame at once, and the turning loop over that same frame when it plays. Its edge melts into the empty desk.
      */}
      <div
        className="absolute bg-[image:var(--lg-logo-day)] bg-cover dark:bg-[image:var(--lg-logo-night)] [mask-image:radial-gradient(closest-side,#000_80%,transparent)]"
        style={{ left: `${LOGO_BOX.left * 100}%`, top: `${LOGO_BOX.top * 100}%`, width: `${LOGO_BOX.width * 100}%`, height: `${LOGO_BOX.height * 100}%` }}
      >
        {spin ? (
          <video
            ref={video}
            key={spin}
            src={spin}
            autoPlay
            muted
            loop
            playsInline
            disablePictureInPicture
            preload="auto"
            className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 data-[on]:opacity-100"
            onPlaying={(e) => e.currentTarget.setAttribute("data-on", "")}
          />
        ) : null}
      </div>
      {FLYERS.map(({ Icon, ...f }) => (
        <span
          key={f.label}
          className="lg-fly"
          style={{ "--sx": `${f.sx * 100}cqw`, "--d": `${f.dur}s`, "--w": `${-f.delay}s` } as CSSProperties}
        >
          {/* a flat chip: white with a hairline in the day, smoked glass at night; the icon in a Frenz colour */}
          <i
            className={`bg-white/95 shadow-[0_8px_22px_-10px_rgba(40,24,8,0.45)] ring-1 ring-black/[0.06] dark:bg-[#1b1512]/90 dark:ring-white/10 ${f.tone === "blue" ? "text-frenz-blue" : "text-frenz-violet"}`}
            style={{ "--sy": `${f.sy * 222}cqw`, "--r": `${f.sx > 0 ? 14 : -14}deg` } as CSSProperties}
          >
            <Icon aria-hidden />
          </i>
        </span>
      ))}
    </div>
  );
}
