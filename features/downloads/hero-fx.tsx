"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";

/**
 * The alive hero background (owner, 2026-11-28, design/frenzsave-hero-alive.html: "a premium and lively hero … every
 * animation should load after the page opens and only light weight CSS to never cause over heating").
 *
 * Behind the header and the hero of the landing and /downloads: four soft colour fields drifting on long, unrelated
 * loops, a quiet dot grid at the top, a small glowing brick that drifts, shatters and rebuilds itself, a hairline halo with a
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
      {/* the brick: six pieces in two courses, each with its own shatter path (owner, 2026-11-28) */}
      <i className="fz-fx__brick">
        <i style={{ left: 0, top: 0, "--x": "-26px", "--y": "-20px", "--r": "-38deg" } as CSSProperties} />
        <i style={{ left: 18, top: 0, "--x": "2px", "--y": "-30px", "--r": "24deg" } as CSSProperties} />
        <i style={{ left: 36, top: 0, "--x": "28px", "--y": "-16px", "--r": "52deg" } as CSSProperties} />
        <i style={{ left: -9, top: 11, "--x": "-30px", "--y": "16px", "--r": "30deg" } as CSSProperties} />
        <i style={{ left: 9, top: 11, "--x": "-4px", "--y": "28px", "--r": "-46deg" } as CSSProperties} />
        <i style={{ left: 27, top: 11, "--x": "24px", "--y": "22px", "--r": "-22deg" } as CSSProperties} />
      </i>
      <i className="fz-fx__grain" />
    </div>
  );
}
