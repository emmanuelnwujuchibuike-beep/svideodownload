"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";

/**
 * The alive hero background (owner, 2026-11-28, design/frenzsave-hero-alive.html: "a premium and lively hero … every
 * animation should load after the page opens and only light weight CSS to never cause over heating").
 *
 * Behind the header and the hero of the landing and /downloads: four soft colour fields drifting on long, unrelated
 * loops, a quiet dot grid at the top, a faint black brick wall behind the whole hero that breaks apart and rebuilds, a hairline halo with a
 * travelling arc and a fine tick ring turning the other way (top right, where the mock-up's spreading ring was — same day:
 * "too amateur … upgrade it to look more professional and more modern and futuristic"), a fine grain. The mock-up's rising flames are gone (owner, 2026-11-28: "remove the moving circle like
 * fire that floats above"). The look is the mock-up's; the cost is not:
 *   · nothing animates but `transform` and `opacity` — the compositor moves finished layers, nothing is repainted per
 *     frame (the mock-up's animated blur filters, animated mask and blend mode are replaced by soft gradients and a
 *     plain-opacity grain; globals.css `.fz-fx`);
 *   · it starts only AFTER the page has opened — the window `load` event, then an idle moment — and fades in, so the
 *     first paint and LCP are exactly what they were;
 *   · it pauses the moment it scrolls out of view, never runs for Reduce Motion or Data Saver, and is off in dark mode.
 */
/*
  The wall's blocks: 6 columns × 4 rows of 144 × 96 px (4 × 3 brick tiles), so the joints line up when the wall is
  whole. Each block breaks away from the wall's centre on its own fixed path — the same every visit, no randomness.
*/
const WALL = Array.from({ length: 24 }, (_, i) => {
  const c = i % 6;
  const r = Math.floor(i / 6);
  const jitter = ((i * 37) % 11) - 5;
  return { c, r, x: Math.round((c - 1.5) * 9 + jitter), y: Math.round((r - 1.5) * 12 - jitter / 2), rot: (i % 2 ? 1 : -1) * (5 + ((i * 7) % 9)) };
});

export function HeroFx() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
    if (nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let idle = 0;
    let timer = 0;
    const turnOn = () => el.classList.add("is-on");
    const start = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) idle = ric(turnOn, { timeout: 1500 });
      else timer = window.setTimeout(turnOn, 300);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });

    // pause while off screen — nothing ticks for a background nobody can see
    const io = new IntersectionObserver(([e]) => el.classList.toggle("is-paused", !e?.isIntersecting));
    io.observe(el);

    return () => {
      window.removeEventListener("load", start);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      io.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="fz-fx" aria-hidden="true">
      <i className="fz-fx__aur fz-fx__a1" />
      <i className="fz-fx__aur fz-fx__a2" />
      <i className="fz-fx__aur fz-fx__a3" />
      <i className="fz-fx__aur fz-fx__a4" />
      <i className="fz-fx__grid" />
      <i className="fz-fx__halo" />
      <i className="fz-fx__ticks" />
      {/* the brick wall behind the whole hero: blocks of the wall that break apart and lock back (owner, 2026-11-28) */}
      <i className="fz-fx__wall">
        {WALL.map((b) => (
          <i
            key={`${b.c}-${b.r}`}
            className={b.c >= 3 ? "is-far" : undefined}
            style={{ left: b.c * 144, top: b.r * 96, "--x": `${b.x}px`, "--y": `${b.y}px`, "--r": `${b.rot}deg` } as CSSProperties}
          />
        ))}
      </i>
      <i className="fz-fx__grain" />
    </div>
  );
}
