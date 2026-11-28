import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-28 (design/frenzsave-hero-alive.html): "a premium and lively hero … every animation should load after
  the page opens and only light weight CSS to never cause over heating". Guards that the alive hero stays cheap.
*/
const css = readFileSync("app/globals.css", "utf8");
const block = (src: string) => {
  const from = src.indexOf("/* ── THE ALIVE HERO");
  const to = src.indexOf("/* dark mode keeps its own quiet wash", from);
  return src.slice(from, to);
};

/** Problems that would make the alive hero heavy: a non-compositor property animated, a filter / blend, or an animation attached before `.is-on`. */
function heavy(src: string): string[] {
  const out: string[] = [];
  const fx = src.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of fx.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
    const props = [...(m[2] ?? "").matchAll(/([a-z-]+)\s*:/g)].map((p) => p[1]);
    for (const p of props) if (p !== "transform" && p !== "opacity") out.push(`${m[1]} animates ${p}`);
  }
  if (/filter\s*:\s*blur|backdrop-filter|mix-blend-mode|will-change/.test(fx)) out.push("filter / blend / will-change");
  for (const rule of fx.replace(/@keyframes[\s\S]*?\}\s*\}/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = rule[1] ?? "";
    if (/(^|[\s;])animation(-name)?\s*:(?!\s*none)/.test(rule[2] ?? "") && !/\.fz-fx\.is-on/.test(sel) && !/prefers-reduced-motion|\.is-paused/.test(sel)) {
      out.push(`animation attached before .is-on: ${sel.trim().split("\n").pop()}`);
    }
  }
  return out;
}

describe("the alive hero is light", () => {
  it("only transform and opacity animate, no filter or blend, nothing before the page has opened", () => {
    const fx = block(css);
    expect(fx.length).toBeGreaterThan(1000);
    expect(heavy(fx)).toEqual([]);
  });

  it("teeth: a blur, an animated mask, or an animation that runs from first paint are caught", () => {
    const fx = block(css);
    expect(heavy(fx + "\n.fz-fx__x { filter: blur(46px); }")).not.toEqual([]);
    expect(heavy(fx + "\n@keyframes bad { to { mask-size: 400% 400%; } }")).not.toEqual([]);
    expect(heavy(fx + "\n.fz-fx__x {\n  animation: fz-fx-a1 9s infinite;\n}")).not.toEqual([]);
  });

  it("starts after load and an idle moment, pauses off screen, never for Reduce Motion or Data Saver", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    expect(c).toContain('if (document.readyState === "complete") start();');
    expect(c).toContain('else window.addEventListener("load", start, { once: true });');
    expect(c).toContain("idle = ric(turnOn, { timeout: 1500 });");
    expect(c).toContain('el.classList.toggle("is-paused", !e?.isIntersecting)');
    expect(c).toContain('if (nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;');
    expect(css).toMatch(/\.dark \.fz-fx \{\s*display: none;/);
  });

  it("has no rising flames (owner, 2026-11-28: \"remove the moving circle like fire that floats above\")", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    expect(c).not.toMatch(/fz-fx__p\b|EMBERS/);
    // nor the spreading pulse ring ("the wave animation is too amateur")
    expect(c).not.toContain("fz-fx__pulse");
    const rules = block(css).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toMatch(/fz-fx__pulse|fz-fx-pulse/);
    // premium is slow: the colour fields take at least 30 s per loop, and nothing else in the hero is quicker than 12 s
    const timed = [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap((r) => {
      const d = /animation(?:-duration)?:\s*(?:fz-fx-[\w-]+\s+)?(\d+(?:\.\d+)?)s/.exec(r[2] ?? "");
      return d ? [{ sel: (r[1] ?? "").trim(), s: Number(d[1]) }] : [];
    });
    expect(timed.length).toBeGreaterThanOrEqual(7);
    for (const t of timed) expect(t.s, t.sel).toBeGreaterThanOrEqual(/fz-fx__a/.test(t.sel) ? 30 : 12);
    expect(block(css).replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\.fz-fx__p\b|fz-fx-rise|fz-fx-flick/);
  });

  it("the halo replaces the ring (owner, 2026-11-28: \"more professional and more modern and futuristic\")", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    for (const el of ["fz-fx__halo", "fz-fx__ticks"]) expect(c).toContain(`<i className="${el}" />`);
    const rules = block(css).replace(/\/\*[\s\S]*?\*\//g, "");
    // it only turns: rotate keyframes, never a scale (the old spreading ring was a scale)
    expect(rules).toMatch(/@keyframes fz-fx-spin \{\s*from \{ transform: rotate\(0deg\); \}\s*to \{ transform: rotate\(360deg\); \}/);
    expect(rules).toMatch(/\.fz-fx\.is-on \.fz-fx__halo \{[^}]*animation: fz-fx-spin 24s linear infinite;/);
    expect(rules).toMatch(/\.fz-fx\.is-on \.fz-fx__ticks \{[^}]*animation: fz-fx-spin 60s linear infinite reverse;/);
  });

  it("no light scan, no small brick: a faint black brick wall behind the whole hero breaks and rebuilds (owner, 2026-11-28)", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    const rules = block(css).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(c).not.toMatch(/fz-fx__scan|fz-fx__brick/);
    expect(rules).not.toMatch(/fz-fx__scan|fz-fx-scan|fz-fx__brick|fz-fx-shard/);
    // 24 blocks of 144 × 96 — whole brick tiles (36 × 32), so the joints line up when the wall is whole
    expect(c).toContain("const WALL = Array.from({ length: 24 }");
    expect(c).toContain("left: b.c * 144, top: b.r * 96");
    expect(rules).toMatch(/\.fz-fx__wall > i \{[^}]*width: 144px;\s*height: 96px;[^}]*background-size: 36px 32px;/);
    // black bricks, faint enough for the headline
    expect(rules).toMatch(/fill='%23000'/);
    const op = Number(/\.fz-fx__wall > i \{[^}]*opacity: ([\d.]+);/.exec(rules)?.[1]);
    expect(op).toBeGreaterThan(0);
    expect(op).toBeLessThanOrEqual(0.1);
    // whole at the start and the end of the loop, apart in the middle — translate / rotate / opacity only
    const kf = /@keyframes fz-fx-block \{([\s\S]*?\})\s*\}/.exec(rules)?.[1] ?? "";
    expect(kf).toMatch(/0%, 40% \{ transform: translate3d\(0, 0, 0\) rotate\(0deg\);/);
    expect(kf).toMatch(/52% \{ transform: translate3d\(var\(--x\), var\(--y\), 0\) rotate\(var\(--r\)\);/);
    expect(kf).toMatch(/82%, 100% \{ transform: translate3d\(0, 0, 0\) rotate\(0deg\);/);
    expect(rules).toMatch(/\.fz-fx\.is-on \.fz-fx__wall > i \{\s*animation: fz-fx-block 14s/);
    // its blocks pause off screen with the rest, and phones carry only the columns they can see
    expect(rules).toMatch(/\.fz-fx\.is-paused \.fz-fx__wall > i \{\s*animation-play-state: paused !important;/);
    expect(rules).toMatch(/@media \(max-width: 479px\) \{\s*\.fz-fx__wall > \.is-far \{\s*display: none;/);
  });

  it("is behind the hero on both pages", () => {
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).toMatch(/<div className="fz-cover-top relative isolate[^"]*">\s*<HeroFx \/>\s*<SiteHeader landing cover \/>/);
    expect(readFileSync("features/downloads/downloads-page.tsx", "utf8")).toMatch(/<HeroFx \/>\s*<HomeHero \/>/);
  });
});
