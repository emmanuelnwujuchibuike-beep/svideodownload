"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";

/**
 * The alive hero background (owner, 2026-11-28, design/frenzsave-hero-alive.html: "a premium and lively hero … every
 * animation should load after the page opens and only light weight CSS to never cause over heating").
 *
 * Behind the header and the hero of the landing and /downloads: a soft lilac-blue aurora drifting, a dot grid with a
 * pulse ring, rising violet and blue flames, a fine grain. The look is the mock-up's; the cost is not:
 *   · nothing animates but `transform` and `opacity` — the compositor moves finished layers, nothing is repainted per
 *     frame (the mock-up's animated blur filters, animated mask and blend mode are replaced by soft gradients, a
 *     scaling glow ring and a plain-opacity grain; globals.css `.fz-fx`);
 *   · it starts only AFTER the page has opened — the window `load` event, then an idle moment — and fades in, so the
 *     first paint and LCP are exactly what they were;
 *   · it pauses the moment it scrolls out of view, never runs for Reduce Motion or Data Saver, and is off in dark mode.
 */
// class names written out in full: the first-paint CSS keeps only names it can find in this file (scripts/critical-css.mjs)
const EMBERS: ReadonlyArray<{ c?: string; left: string; top: number; d: number; dl: number; dx: number; fl: number }> = [
  { left: "12%", top: 230, d: 7, dl: -1, dx: 8, fl: 0 },
  { c: "is-s", left: "24%", top: 300, d: 9, dl: -4, dx: -10, fl: 0.05 },
  { c: "is-sm", left: "38%", top: 262, d: 8, dl: -2.5, dx: 12, fl: 0.1 },
  { c: "is-s", left: "52%", top: 318, d: 10, dl: -6, dx: -6, fl: 0.03 },
  { left: "66%", top: 242, d: 7.5, dl: -3.5, dx: 10, fl: 0.08 },
  { c: "is-s is-sm", left: "78%", top: 292, d: 8.5, dl: -0.5, dx: -12, fl: 0.12 },
  { left: "90%", top: 252, d: 9.5, dl: -5, dx: 6, fl: 0.06 },
  { c: "is-s", left: "6%", top: 330, d: 11, dl: -7, dx: 14, fl: 0.02 },
  { c: "is-sm", left: "58%", top: 205, d: 6.5, dl: -2, dx: -8, fl: 0.09 },
  { left: "31%", top: 325, d: 8.8, dl: -6.6, dx: 9, fl: 0.14 },
  { c: "is-sm", left: "84%", top: 330, d: 7.8, dl: -1.8, dx: -9, fl: 0.04 },
];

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
      <i className="fz-fx__pulse" />
      {EMBERS.map((e, i) => (
        <i
          key={i}
          className={e.c ? `fz-fx__p ${e.c}` : "fz-fx__p"}
          style={{ left: e.left, top: e.top, "--d": `${e.d}s`, "--dl": `${e.dl}s`, "--dx": `${e.dx}px`, "--fl": `${e.fl}s` } as CSSProperties}
        />
      ))}
      <i className="fz-fx__grain" />
    </div>
  );
}
