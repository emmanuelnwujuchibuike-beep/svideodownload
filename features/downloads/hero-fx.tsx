"use client";

import { useEffect, useRef } from "react";

/**
 * The brick hero (owner, 2026-11-28, design/frenzsave-hero-bricks.html — chosen: "build the dark design, light").
 *
 * Behind the header and hero of the landing and /downloads: a dark purple brick wall with a glowing light travelling
 * underneath, corner to corner every 6 s. Light breaks through the mortar; the bricks near its path lift, tilt and
 * crack as it passes. It replaces the same day's light "alive hero". The look is the design file's; the cost is not:
 *   · only `transform` and `opacity` animate (globals.css `.fz-fx`) — no will-change, no filter, no blend mode;
 *   · of the ~110 bricks only the ones within BAND px of the light's path move; the rest are drawn once;
 *   · the bricks are built only AFTER the page has opened — the window `load` event, then an idle moment — so first
 *     paint is the plain dark ground and LCP is untouched; they are rebuilt (debounced) only when the width changes;
 *   · it pauses the moment it scrolls out of view; under Reduce Motion or Data Saver the wall is built still, and nothing
 *     moves.
 */

/** Bricks within this distance (px) of the light's path move; every other brick is static. */
export const BAND = 70;
const BW = 52;
const BH = 26;
const GAP = 3;
/** One pass of the light, seconds (matches fz-fx-travel / fz-fx-push in globals.css). */
const PERIOD = 6;

/** A deterministic 0–1 hash of a position — the same wall on every visit, no Math.random. */
function hash(a: number, b: number, k1: number, k2: number, m: number): number {
  const v = Math.sin(a * k1 + b * k2) * m;
  return v - Math.floor(v);
}

export interface Brick {
  x: number;
  y: number;
  l: number;
  /** null = a static brick; otherwise its animation delay and lift */
  live: { d: number; px: number; py: number; r: number } | null;
}

/** The wall for a W × H hero, and the light's path across it. Pure, so it can be tested. */
export function buildWall(W: number, H: number): { bricks: Brick[]; path: { x0: number; y0: number; x1: number; y1: number } } {
  const sx = W / 360;
  const x0 = -100 * sx;
  const y0 = -80;
  const x1 = 460 * sx;
  const y1 = 440;
  const vx = x1 - x0;
  const vy = y1 - y0;
  const vv = vx * vx + vy * vy;
  const len = Math.sqrt(vv);
  const bricks: Brick[] = [];
  for (let r = 0, y = 0; y < H; r++, y += BH + GAP) {
    const off = r % 2 ? -(BW + GAP) / 2 : 0;
    for (let x = off; x < W; x += BW + GAP) {
      const cx = x + BW / 2;
      const cy = y + BH / 2;
      const rnd = hash(cx, cy, 12.9898, 78.233, 43758.5453);
      const rnd2 = hash(cx, cy, 39.3, 11.7, 9631.7);
      // how far this brick sits from the light's straight path
      const dist = Math.abs((cx - x0) * vy - (cy - y0) * vx) / len;
      // when the light passes it (0–1 along the path)
      const s = ((cx - x0) * vx + (cy - y0) * vy) / vv;
      bricks.push({
        x: Math.round(x * 10) / 10,
        y,
        l: Math.round((17 + rnd * 6) * 10) / 10,
        live:
          dist <= BAND
            ? {
                d: Math.round((s * PERIOD - 0.36 - PERIOD) * 100) / 100,
                px: Math.round((rnd - 0.5) * 80) / 10,
                py: Math.round((-2 - rnd2 * 5) * 10) / 10,
                r: Math.round((rnd2 - 0.5) * 90) / 10,
              }
            : null,
      });
    }
  }
  return { bricks, path: { x0, y0, x1, y1 } };
}

export function HeroFx() {
  const ref = useRef<HTMLDivElement>(null);
  const wallRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    const wall = wallRef.current;
    if (!el || !wall) return;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
    const still = !!nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let builtFor = 0;
    const build = () => {
      const W = el.offsetWidth;
      if (!W || W === builtFor) return;
      builtFor = W;
      const { bricks, path } = buildWall(W, el.offsetHeight);
      el.style.setProperty("--fx-x0", `${path.x0}px`);
      el.style.setProperty("--fx-y0", `${path.y0}px`);
      el.style.setProperty("--fx-x1", `${path.x1}px`);
      el.style.setProperty("--fx-y1", `${path.y1}px`);
      // one string, one write — the bricks never touch React state
      wall.innerHTML = bricks
        .map((b) =>
          b.live && !still
            ? `<i class="is-live" style="left:${b.x}px;top:${b.y}px;--l:${b.l}%;--d:${b.live.d}s;--px:${b.live.px}px;--py:${b.live.py}px;--r:${b.live.r}deg"></i>`
            : `<i style="left:${b.x}px;top:${b.y}px;--l:${b.l}%"></i>`,
        )
        .join("");
    };

    let idle = 0;
    let timer = 0;
    let resizeTimer = 0;
    const turnOn = () => {
      build();
      el.classList.add(still ? "is-still" : "is-on");
    };
    const start = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) idle = ric(turnOn, { timeout: 1500 });
      else timer = window.setTimeout(turnOn, 300);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });

    // a new width needs a new wall (debounced); a height-only change (the phone's bar sliding) does not
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (el.classList.contains("is-on") || el.classList.contains("is-still")) build();
      }, 200);
    };
    window.addEventListener("resize", onResize, { passive: true });

    // pause while off screen — nothing ticks for a background nobody can see
    const io = new IntersectionObserver(([e]) => el.classList.toggle("is-paused", !e?.isIntersecting));
    io.observe(el);

    return () => {
      window.removeEventListener("load", start);
      window.removeEventListener("resize", onResize);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      window.clearTimeout(resizeTimer);
      io.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="fz-fx" aria-hidden="true">
      <i className="fz-fx__under" />
      <i className="fz-fx__core" />
      <i className="fz-fx__core is-b" />
      <i ref={wallRef} className="fz-fx__wall" />
      <i className="fz-fx__shade" />
    </div>
  );
}
