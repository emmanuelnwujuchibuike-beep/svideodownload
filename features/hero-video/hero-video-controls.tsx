"use client";

import { ArrowRight, Eye, EyeOff, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";


import { cn } from "@/lib/utils";

import { heroVideoStore } from "./hero-video-store";

/**
 * The hero video's ONE control pill (owner's design, 2026-12-04): the speaker, a hairline, then "Hide Text" — a dark pill
 * at the top right of the hero, under the header (no backdrop blur: a blur over a playing video is redrawn every frame).
 *
 *  · Dots (two videos): which one is on screen; a tap slides to the other — the keyboard's way to do what a swipe does.
 *  · Speaker: muted on every load; a tap turns on the sound of the video on screen and the choice follows the turns
 *    (hero-video-show.tsx). Shown only once a video can play here (not for Reduce Motion / Data Saver).
 *  · Hide Text: hides the hero's heading and line (<html data-hero-text="hidden">, globals.css) so the video is seen
 *    whole. Never touches the video. The words fade where they are — nothing below moves. The choice lasts while the
 *    visitor moves around the site and resets on a fresh load; leaving the page puts the words back.
 *
 * Under the pill (owner, 2026-12-04): a small "Made with Frenz AI" emblem — like the badge on a car: the mark, fine
 * letter-spaced capitals, a thin bright edge — which STAYS when the text is hidden (it belongs to the picture), and a
 * "Try out" link to Frenz AI beside it, which hides with the text (globals.css .fz-hero-try). The Frenz AI page itself
 * passes no link.
 *
 * On a PICTURE slide (owner, 2026-12-13: "remove this section when there's image in the hero, this should only show on
 * video hero") the speaker, Hide Text and the emblem go; the dots and "Try out" stay. The words come back on a picture
 * (its Hide Text button is gone) and the visitor's choice returns with the next video.
 */

let rememberedHidden = false;
const ATTR = "data-hero-text";

export function HeroVideoControls({ className, tryHref = "/ai" }: { className?: string; /** "Try out" → here; null = no link (the Frenz AI page) */ tryHref?: string | null }) {
  const { available, sound, note, count, index, picture } = useSyncExternalStore(heroVideoStore.subscribe, heroVideoStore.get, heroVideoStore.getServer);
  const [hidden, setHidden] = useState(false);

  // the remembered choice comes back with the page; the words are put back when the page goes
  useEffect(() => {
    const root = document.documentElement;
    if (rememberedHidden) {
      root.setAttribute(ATTR, "hidden");
      setHidden(true);
    }
    return () => root.removeAttribute(ATTR);
  }, []);

  // a picture slide shows its words (it has no Hide Text button); the next video takes the visitor's choice back
  useEffect(() => {
    const root = document.documentElement;
    if (picture) root.removeAttribute(ATTR);
    else if (hidden) root.setAttribute(ATTR, "hidden");
  }, [picture, hidden]);

  const flipText = () => {
    const next = !hidden;
    rememberedHidden = next;
    setHidden(next);
    if (next) document.documentElement.setAttribute(ATTR, "hidden");
    else document.documentElement.removeAttribute(ATTR);
  };

  // a thin white ring at the edge, nothing filled (owner, 2026-12-04: "too big … just ring by edge only"); hover only where
  // there is a real pointer — on a phone a tapped :hover stayed lit (the owner's screenshot)
  const ring =
    "relative flex h-8 w-8 items-center justify-center rounded-full text-white ring-1 ring-inset ring-white/70 transition [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.55))] before:absolute before:-inset-1.5 before:content-[''] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-95 [@media(hover:hover)]:hover:bg-white/10";

  return (
    <div className={cn("relative flex flex-col items-end", className)}>
      <div className="flex h-8 items-center gap-2">
        {available && count > 1 ? (
          <div role="group" aria-label="Hero videos" className="flex h-8 items-center">
            {Array.from({ length: count }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => heroVideoStore.goTo(i)}
                aria-label={`Show video ${i + 1}`}
                aria-current={i === index ? "true" : undefined}
                className="relative flex h-8 w-5 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span aria-hidden className={cn("block h-1.5 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.5)] transition-[width,opacity] duration-300", i === index ? "w-3.5 opacity-100" : "w-1.5 opacity-60")} />
              </button>
            ))}
          </div>
        ) : null}
        {available && !picture ? (
          <button type="button" onClick={() => heroVideoStore.toggleSound()} aria-pressed={sound} aria-label={sound ? "Turn sound off" : "Turn sound on"} title={sound ? "Sound on" : "Sound off"} className={ring}>
            {sound ? <Volume2 aria-hidden className="h-4 w-4" /> : <VolumeX aria-hidden className="h-4 w-4" />}
          </button>
        ) : null}
        {picture ? null : (
        <button type="button" onClick={flipText} aria-pressed={hidden} aria-label={hidden ? "Show text" : "Hide text"} title={hidden ? "Show text" : "Hide text"} className={ring}>
          {hidden ? <Eye aria-hidden className="h-4 w-4" /> : <EyeOff aria-hidden className="h-4 w-4" />}
        </button>
        )}
      </div>
      {/* the emblem stays with the picture — 35 % smaller than the old pill, lettering only, no logo (owner, 2026-12-04);
          "Try out" goes with the words, at the emblem's height so the row stays tight */}
      <div className="mt-2 flex items-center gap-2">
        {tryHref ? (
          <Link
            href={tryHref}
            className="fz-hero-try inline-flex h-[23.4px] items-center gap-1 rounded-full px-2 text-[13px] font-semibold text-white [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.55))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            Try out
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        ) : null}
        {picture ? null : (
        <span className="inline-flex h-[23.4px] select-none items-center rounded-[6.5px] bg-[linear-gradient(180deg,rgba(28,24,48,0.8),rgba(10,8,22,0.8))] px-[7.8px] shadow-[inset_0_1px_0_rgba(255,255,255,0.35),inset_0_-1px_0_rgba(0,0,0,0.5),0_3px_9px_-3px_rgba(0,0,0,0.6)] ring-1 ring-[rgba(220,220,235,0.45)]">
          <span className="bg-[linear-gradient(180deg,#ffffff_0%,#e4e4ee_45%,#a9a9bd_100%)] bg-clip-text text-[7.15px] font-bold uppercase leading-none tracking-[0.16em] text-transparent">
            Made with Frenz AI
          </span>
        </span>
        )}
      </div>
      <p aria-live="polite" className={cn("mt-2 max-w-[16rem] rounded-xl bg-black/65 px-3 py-1.5 text-right text-xs font-semibold text-white transition-opacity", note ? "opacity-100" : "pointer-events-none absolute top-full opacity-0")}>
        {note}
      </p>
    </div>
  );
}
