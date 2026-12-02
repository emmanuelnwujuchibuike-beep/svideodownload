"use client";

import { useEffect, useRef } from "react";

import { wantsStill } from "@/features/downloads/hero-still";

/**
 * The landing's sound-wave hero, behind the Frenz AI welcome carousel (owner, 2026-12-01: "make the landing/Download hero wave
 * animation show here in the AI welcome page hero … remove the image and video that was there … let this animation be in all of
 * the hero slides").
 *
 * ONE wave for the whole carousel, not one per slide: it sits behind the track, so every slide has it and only the words swipe
 * over it. It is the landing's own scene — the same shader (features/downloads/hero-wave.ts mountWave), the same night sky — so
 * the two heroes can never drift apart.
 *
 * Cheap, as the landing's is: first paint is only the CSS sky (globals.css .ai-wave); the scene is its own small chunk, fetched
 * with import() once the page has opened and the browser is idle, and it fades in over the sky. It draws only while `active`
 * (on screen, the tab visible, not paused by the member) — otherwise it rests on its last frame. Reduce Motion, Data Saver and
 * low-memory devices get one still frame; no GPU, no scene: the CSS sky stays.
 */
type Wave = { setActive(on: boolean): void; destroy(): void };

export function AiWaveBg({ active }: { active: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const wave = useRef<Wave | null>(null);
  const activeNow = useRef(active);
  activeNow.current = active;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let gone = false;
    let timer = 0;
    const start = () => {
      void import("@/features/downloads/hero-wave")
        .then(({ mountWave }) => {
          if (gone) return;
          wave.current = mountWave(el, {
            still: wantsStill(),
            // soft and light (owner, 2026-12-01: "doesn't compete with the first landing"): 20 fps, half speed, a lower pixel ratio
            calm: true,
            active: activeNow.current,
            // the landing places the ribbons under its lede; here the words sit low, so a stand-in line 40% down the hero lifts the
            // ribbons above them and the headline rests on the darker grid floor
            lede: () => ({ getBoundingClientRect: () => ({ bottom: el.getBoundingClientRect().top + el.clientHeight * 0.4 }) }) as unknown as HTMLElement,
            onReady: () => el.classList.add("is-on"),
          });
        })
        .catch(() => undefined);
    };
    // once the page has opened, then an idle moment — never in the way of the first paint
    // not in the way of the page opening (owner, 2026-12-01: "the AI page is taking time to open"): after load, then a short beat, then idle
    const idle = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) timer = window.setTimeout(() => ric(start, { timeout: 2500 }), 1200);
      else timer = window.setTimeout(start, 1600);
    };
    if (document.readyState === "complete") idle();
    else window.addEventListener("load", idle, { once: true });
    return () => {
      gone = true;
      window.clearTimeout(timer);
      window.removeEventListener("load", idle);
      wave.current?.destroy();
      wave.current = null;
    };
  }, []);

  useEffect(() => {
    wave.current?.setActive(active);
  }, [active]);

  return <div ref={host} aria-hidden="true" className="ai-wave" />;
}
