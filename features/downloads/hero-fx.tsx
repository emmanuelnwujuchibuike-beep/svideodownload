"use client";

import { useEffect, useRef } from "react";

/**
 * The brick hero (owner, 2026-11-28, design/frenzsave-hero-bricks.html — chosen: "build the dark design, light").
 *
 * Behind the header and hero of the landing and /downloads: a dark purple brick wall with a glowing light travelling
 * underneath, corner to corner every 6 s. Light breaks through the mortar; the bricks near its path rise toward you,
 * tilt away from the light, crack apart and land with a small thud, light spilling up their edges (the realistic
 * version of the file, owner 2026-11-28: "it looks like cartoon"). It replaces the same day's light "alive hero". The look is the design file's; the cost is not:
 *   · only `transform` and `opacity` animate (globals.css `.fz-fx`) — no will-change, no filter, no blend mode;
 *   · of the ~110 bricks only the ones within BAND px of the light's path move; the rest are drawn once;
 *   · the bricks are built only AFTER the page has opened — the window `load` event, then an idle moment — so first
 *     paint is the plain dark ground and LCP is untouched; they are rebuilt (debounced) only when the width changes;
 *   · it pauses the moment it scrolls out of view; under Reduce Motion or Data Saver the wall is built still, and nothing
 *     moves.
 */

/** Bricks within this distance (px) of the light's path move; every other brick is drawn once and never touched. */
export const BAND = 62;
const BW = 50;
const BH = 24;
const GAP = 4;
/** One pass of the light, seconds (matches fz-fx-travel / fz-fx-push in globals.css). */
const PERIOD = 6;

/** A deterministic 0–1 hash of a position — the same wall on every visit, no Math.random. */
function hash(a: number, b: number, k1: number, k2: number, m: number): number {
  const v = Math.sin(a * k1 + b * k2) * m;
  return v - Math.floor(v);
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export interface Brick {
  x: number;
  y: number;
  /** face lightness (%), hue, and where its clay texture starts */
  l: number;
  hu: number;
  tx: number;
  ty: number;
  /** null = a static brick; otherwise when the light reaches it and how it lifts */
  live: { d: number; px: number; py: number; rx: number; ry: number; rz: number } | null;
}

/**
 * The wall for a W × H hero, and the light's path across it (design/frenzsave-hero-bricks.html, the realistic one).
 * A lifting brick tilts AWAY from the way the light travels — like something rolling underneath — with a little
 * per-brick variation. Pure, so it can be tested.
 */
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
  const ux = vx / len;
  const uy = vy / len;
  const bricks: Brick[] = [];
  for (let r = 0, y = 0; y < H; r++, y += BH + GAP) {
    const off = r % 2 ? -(BW + GAP) / 2 : 0;
    for (let x = off; x < W; x += BW + GAP) {
      const cx = x + BW / 2;
      const cy = y + BH / 2;
      const n1 = hash(cx, cy, 12.9898, 78.233, 43758.5453);
      const n2 = hash(cx, cy, 39.3, 11.7, 9631.7);
      const n3 = hash(cx, cy, 7.1, 53.9, 2741.3);
      // how far this brick sits from the light's straight path, and when the light reaches it (0–1)
      const dist = Math.abs((cx - x0) * vy - (cy - y0) * vx) / len;
      const s = ((cx - x0) * vx + (cy - y0) * vy) / vv;
      bricks.push({
        x: r1(x),
        y,
        l: r1(14 + n1 * 7),
        hu: Math.round(255 + n3 * 14),
        tx: Math.round(n2 * 120),
        ty: Math.round(n3 * 120),
        live:
          dist <= BAND
            ? {
                d: Math.round((s * PERIOD - 0.5 - PERIOD) * 100) / 100,
                px: r1(ux * 3 + (n1 - 0.5) * 4),
                py: r1(uy * 3 + (n2 - 0.5) * 4),
                rx: r1(-uy * 14 + (n1 - 0.5) * 8),
                ry: r1(ux * 14 + (n2 - 0.5) * 8),
                rz: r1((n3 - 0.5) * 4),
              }
            : null,
      });
    }
  }
  return { bricks, path: { x0, y0, x1, y1 } };
}

/*
  🔴 THE MOTION IS WEB ANIMATIONS WITH PLAIN NUMBERS, NEVER CSS KEYFRAMES WITH var() (measured 2026-11-28, production
  build, iPhone 14 emulation): the same motion as CSS @keyframes reading --px / --rx … cost the main thread ~60 style
  recalculations and ~0.5 s of style work every 5 s on the landing — the page rendered main-thread frames the whole time
  it ran. As element.animate() with every value resolved, it measured 0 recalculations and 0 ms: the compositor runs it
  alone. (On a blank page both were free; something in the full app makes var()-keyframes tick on the main thread.)
*/
const ease = { lift: "cubic-bezier(.3,0,.2,1)", over: "cubic-bezier(.4,0,.6,1)", drop: "cubic-bezier(.55,0,.9,.4)", land: "cubic-bezier(.2,.6,.4,1)" };
const T = (x: number, y: number, z: number, ax: number, ay: number, az = 0) =>
  `translate3d(${r1(x)}px, ${r1(y)}px, ${r1(z)}px) rotateX(${r1(ax)}deg) rotateY(${r1(ay)}deg) rotateZ(${r1(az)}deg)`;

/** The weighty lift of one brick: rise over the bump, tilt, crack apart, thud back with a small bounce. Plain values. */
export function pushKeyframes(l: NonNullable<Brick["live"]>): Keyframe[] {
  return [
    { offset: 0, transform: T(0, 0, 0, 0, 0), easing: ease.lift },
    { offset: 0.06, transform: T(l.px * 0.6, l.py * 0.6, 16, l.rx, l.ry), easing: ease.over },
    { offset: 0.1, transform: T(l.px, l.py, 22, l.rx * -0.5, l.ry * -0.6, l.rz), easing: ease.drop },
    { offset: 0.15, transform: T(0, 0, -3, l.rx * 0.15, 0), easing: ease.land },
    { offset: 0.185, transform: T(0, 0, 2.5, l.rx * -0.08, 0) },
    { offset: 0.22, transform: T(0, 0, -0.8, 0, 0) },
    { offset: 0.25, transform: T(0, 0, 0, 0, 0) },
    { offset: 1, transform: T(0, 0, 0, 0, 0) },
  ];
}
/** Light spilling up the brick's edges as it lifts, and its shadow on the wall behind — opacity only. */
export const SPILL: Keyframe[] = [{ offset: 0, opacity: 0 }, { offset: 0.05, opacity: 0.6 }, { offset: 0.1, opacity: 1 }, { offset: 0.15, opacity: 0 }, { offset: 1, opacity: 0 }];
export const SHADE: Keyframe[] = [{ offset: 0, opacity: 0 }, { offset: 0.06, opacity: 0.55 }, { offset: 0.1, opacity: 0.75 }, { offset: 0.15, opacity: 0 }, { offset: 1, opacity: 0 }];

export function HeroFx() {
  const ref = useRef<HTMLDivElement>(null);
  const wallRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    const wall = wallRef.current;
    if (!el || !wall) return;
    const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
    const still = !!nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const cores = [...el.querySelectorAll<HTMLElement>(".fz-fx__core")];
    const anims: Animation[] = [];
    let visible = true;
    const stopAll = () => {
      for (const a of anims) a.cancel();
      anims.length = 0;
    };
    let builtFor = 0;
    const build = () => {
      const W = el.offsetWidth;
      if (!W || W === builtFor) return;
      builtFor = W;
      const { bricks, path } = buildWall(W, el.offsetHeight);
      stopAll();
      // one string, one write — the bricks never touch React state; the face's look is static CSS variables (drawn once)
      wall.innerHTML = bricks
        .map((b) => {
          const face = `left:${b.x}px;top:${b.y}px;--l:${b.l}%;--hu:${b.hu};--tx:${b.tx}px;--ty:${b.ty}px`;
          return `<i${b.live && !still ? ' class="is-live"' : ""} style="${face}"><b></b></i>`;
        })
        .join("");
      if (still) return;
      const opts = (delay: number): KeyframeAnimationOptions => ({ duration: PERIOD * 1000, iterations: Infinity, delay, easing: "linear" });
      const travel: Keyframe[] = [{ transform: `translate3d(${r1(path.x0)}px, ${path.y0}px, 0)` }, { transform: `translate3d(${r1(path.x1)}px, ${path.y1}px, 0)` }];
      for (const [core, delay] of [[cores[0], 0], [cores[1], -PERIOD * 500]] as const) if (core) anims.push(core.animate(travel, opts(delay)));
      const nodes = wall.children;
      bricks.forEach((b, i) => {
        const node = nodes[i] as HTMLElement | undefined;
        if (!b.live || !node) return;
        const o = opts(b.live.d * 1000);
        anims.push(node.animate(pushKeyframes(b.live), o));
        // the glow and the shadow are pseudo-elements; a browser without pseudoElement support simply skips them
        try {
          anims.push((node.firstElementChild as HTMLElement).animate(SPILL, { ...o, pseudoElement: "::after" }));
          anims.push(node.animate(SHADE, { ...o, pseudoElement: "::before" }));
        } catch {
          /* the brick still lifts */
        }
      });
      if (!visible) for (const a of anims) a.pause();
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
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      for (const a of anims) (visible ? a.play() : a.pause());
    });
    io.observe(el);

    return () => {
      window.removeEventListener("load", start);
      window.removeEventListener("resize", onResize);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      window.clearTimeout(resizeTimer);
      io.disconnect();
      stopAll();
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
