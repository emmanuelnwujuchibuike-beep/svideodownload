"use client";

import { useEffect, useRef } from "react";

/**
 * The 3D brick hero (owner, 2026-11-28, design/frenzsave-hero-bricks-3d.html: "I want everything exactly, on dark mode
 * it should be dark but same design and animation, it must be as 3d and realistic as in the reference but it should
 * never over heat on small device or cause load or slow the page speed").
 *
 * Behind the header and hero of the landing and /downloads: a wall of real 3D lilac → blue bricks; a water-drop ripple
 * spreads from behind the headline — bricks rise, tilt and part, light glows out of the joints, soft shadows fall on the
 * wall, and they glide back. The dark theme is the same wall in deep purple.
 *
 * First paint is only the CSS ground and the haze (globals.css `.fz-fx`) — no script, nothing for LCP to wait on. The
 * wall itself (features/downloads/hero-3d.ts, its own small chunk, no library) is fetched with import() once the page
 * has opened — the window `load` event, then an idle moment — and fades in over its first frame. See hero-3d.ts for why
 * it stays cool: the motion runs on the GPU, 30 fps on phones, off screen it stops.
 */

/** Reduce Motion, Data Saver, or a low-memory device: one still frame of the wall, nothing moves. */
export function wantsStill(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return (
    !!nav.connection?.saveData ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    (typeof nav.deviceMemory === "number" && nav.deviceMemory < 2) ||
    (nav.hardwareConcurrency || 4) <= 2
  );
}

export function HeroFx() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    let handle: { setDark(d: boolean): void; destroy(): void } | null = null;
    let gone = false;
    let idle = 0;
    let timer = 0;

    const turnOn = () => {
      void import("./hero-3d")
        .then(({ mountBrickWall }) => {
          if (gone) return;
          handle = mountBrickWall(el, {
            still: wantsStill(),
            dark: root.classList.contains("dark"),
            onReady: () => el.classList.add("is-on"),
          });
        })
        .catch(() => {
          /* the CSS ground stays — the hero is still whole */
        });
    };
    const start = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) idle = ric(turnOn, { timeout: 1500 });
      else timer = window.setTimeout(turnOn, 300);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });

    // the theme switch repaints the same wall in the other palette
    const mo = new MutationObserver(() => handle?.setDark(root.classList.contains("dark")));
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });

    return () => {
      gone = true;
      window.removeEventListener("load", start);
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (idle && cic) cic(idle);
      window.clearTimeout(timer);
      mo.disconnect();
      handle?.destroy();
    };
  }, []);

  return (
    <div ref={ref} className="fz-fx" aria-hidden="true">
      <i className="fz-fx__veil" />
    </div>
  );
}
