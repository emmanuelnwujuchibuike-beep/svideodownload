"use client";

/**
 * The bottom nav's ink follows what is BEHIND it (owner, 2026-11-05: "make the text colour change by background colour
 * to give a clear view", with ConvertEasy's bar as the reference). Light page behind → dark ink; a dark page, picture
 * or video behind → white ink on the darker glass (globals.css .frenz-nav-on-dark).
 *
 * Three points across the bar's middle are probed with elementsFromPoint (the nav itself skipped); each takes the
 * first solid background colour up its ancestors. A picture, video or canvas counts as dark — its pixels are never
 * read (that would mean decoding them). Most of the three decides.
 *
 * Event-driven only (scroll, resize, route change, theme change), one probe per frame at most and a trailing one after
 * motion stops — nothing runs while the page is still (the overheating rule).
 */
const DARK_LUMINANCE = 0.4;

function parseRgb(c: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/.exec(c);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return [Number(m[1]), Number(m[2]), Number(m[3]), a];
}

export function luminance([r, g, b]: readonly number[]): number {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r ?? 0) + 0.7152 * lin(g ?? 0) + 0.0722 * lin(b ?? 0);
}

/** True when the surface at this element reads dark (a solid dark colour, or media). */
function darkAt(el: Element | null): boolean {
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n instanceof HTMLImageElement || n instanceof HTMLVideoElement || n instanceof HTMLCanvasElement || n instanceof SVGImageElement) return true;
    const cs = getComputedStyle(n);
    if (cs.backgroundImage.includes("url(")) return true;
    // a gradient: the average of its colour stops (the landing's purple "works best as an app" card)
    if (cs.backgroundImage.includes("gradient(")) {
      const stops = (cs.backgroundImage.match(/rgba?\([^)]*\)/g) ?? []).map(parseRgb).filter((c): c is [number, number, number, number] => !!c && c[3] >= 0.5);
      if (stops.length) return stops.reduce((sum, c) => sum + luminance(c), 0) / stops.length < DARK_LUMINANCE;
    }
    const rgb = parseRgb(cs.backgroundColor);
    if (rgb && rgb[3] >= 0.5) return luminance(rgb) < DARK_LUMINANCE;
  }
  // nothing solid all the way up: the page ground (light unless the theme is dark)
  return document.documentElement.classList.contains("dark");
}

export function watchNavBackdrop(wrap: HTMLElement): () => void {
  let frame = 0;
  let trail: ReturnType<typeof setTimeout> | null = null;

  const probe = () => {
    frame = 0;
    const bar = wrap.querySelector("nav") ?? wrap;
    const r = bar.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const y = r.top + r.height / 2;
    let dark = 0;
    for (const f of [0.2, 0.5, 0.8]) {
      const under = document.elementsFromPoint(r.left + r.width * f, y).find((e) => !wrap.contains(e)) ?? null;
      if (darkAt(under)) dark++;
    }
    wrap.classList.toggle("frenz-nav-on-dark", dark >= 2);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(probe);
    if (trail) clearTimeout(trail);
    trail = setTimeout(() => requestAnimationFrame(probe), 180);
  };

  window.addEventListener("scroll", schedule, { passive: true, capture: true });
  window.addEventListener("resize", schedule, { passive: true });
  // the theme switch and route changes re-render the page under the bar
  const themeWatch = new MutationObserver(schedule);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
  window.addEventListener("popstate", schedule);
  schedule();
  return () => {
    if (frame) cancelAnimationFrame(frame);
    if (trail) clearTimeout(trail);
    window.removeEventListener("scroll", schedule, { capture: true });
    window.removeEventListener("resize", schedule);
    window.removeEventListener("popstate", schedule);
    themeWatch.disconnect();
  };
}
