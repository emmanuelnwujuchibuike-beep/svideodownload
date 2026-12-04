"use client";

import { Eye, EyeOff, Volume2, VolumeX } from "lucide-react";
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
 */

let rememberedHidden = false;
const ATTR = "data-hero-text";

export function HeroVideoControls({ className }: { className?: string }) {
  const { available, sound, note, count, index } = useSyncExternalStore(heroVideoStore.subscribe, heroVideoStore.get, heroVideoStore.getServer);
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

  const flipText = () => {
    const next = !hidden;
    rememberedHidden = next;
    setHidden(next);
    if (next) document.documentElement.setAttribute(ATTR, "hidden");
    else document.documentElement.removeAttribute(ATTR);
  };

  return (
    <div className={cn("relative flex flex-col items-end", className)}>
      <div className="flex h-9 items-center rounded-full bg-[rgba(12,10,28,0.55)] text-white shadow-[0_6px_18px_-8px_rgba(0,0,0,0.6)] ring-1 ring-white/15">
        {available && count > 1 ? (
          <>
            <div role="group" aria-label="Hero videos" className="flex h-9 items-center gap-1 pl-2 pr-1.5">
              {Array.from({ length: count }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => heroVideoStore.goTo(i)}
                  aria-label={`Show video ${i + 1}`}
                  aria-current={i === index ? "true" : undefined}
                  className="relative flex h-9 w-5 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span aria-hidden className={cn("block h-1.5 rounded-full bg-white transition-[width,opacity] duration-300", i === index ? "w-3.5 opacity-100" : "w-1.5 opacity-60")} />
                </button>
              ))}
            </div>
            <span aria-hidden className="h-5 w-px bg-white/35" />
          </>
        ) : null}
        {available ? (
          <>
            <button
              type="button"
              onClick={() => heroVideoStore.toggleSound()}
              aria-pressed={sound}
              aria-label={sound ? "Turn sound off" : "Turn sound on"}
              className={cn(
                "relative flex h-9 w-11 items-center justify-center transition before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-95",
                count > 1 ? "" : "rounded-l-full",
              )}
            >
              {sound ? <Volume2 aria-hidden className="h-[18px] w-[18px]" /> : <VolumeX aria-hidden className="h-[18px] w-[18px]" />}
            </button>
            <span aria-hidden className="h-5 w-px bg-white/35" />
          </>
        ) : null}
        <button
          type="button"
          onClick={flipText}
          aria-pressed={hidden}
          className={cn(
            "relative flex h-9 items-center gap-1.5 pl-3 pr-4 text-[13px] font-semibold transition before:absolute before:-inset-y-1 before:inset-x-0 before:content-[''] hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:scale-95",
            available ? "rounded-r-full" : "rounded-full pl-4",
          )}
        >
          {hidden ? <Eye aria-hidden className="h-4 w-4" /> : <EyeOff aria-hidden className="h-4 w-4" />}
          {hidden ? "Show Text" : "Hide Text"}
        </button>
      </div>
      <p aria-live="polite" className={cn("mt-2 max-w-[16rem] rounded-xl bg-black/65 px-3 py-1.5 text-right text-xs font-semibold text-white transition-opacity", note ? "opacity-100" : "pointer-events-none absolute top-full opacity-0")}>
        {note}
      </p>
    </div>
  );
}
