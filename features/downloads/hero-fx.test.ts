import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BAND, buildWall } from "./hero-fx";

/*
  Owner, 2026-11-28 (design/frenzsave-hero-bricks.html, chosen "build the dark design, light"): a dark purple brick wall
  with a light travelling underneath; bricks lift and crack as it passes. And from the first hero brief: "every
  animation should load after the page opens and only light weight CSS to never cause over heating".
*/
const css = readFileSync("app/globals.css", "utf8");
const block = (src: string) => {
  const from = src.indexOf("/* ── THE BRICK HERO");
  const to = src.indexOf("/* where the brick hero is drawn it IS the top of the page", from);
  return src.slice(from, to);
};

/** Problems that would make the hero heavy: a non-compositor property animated, a filter / blend / will-change, or an animation attached before `.is-on`. */
function heavy(src: string): string[] {
  const out: string[] = [];
  const fx = src.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of fx.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) {
    const props = [...(m[2] ?? "").matchAll(/([a-z-]+)\s*:/g)].map((p) => p[1]);
    for (const p of props) if (p !== "transform" && p !== "opacity") out.push(`${m[1]} animates ${p}`);
  }
  if (/filter\s*:|backdrop-filter|mix-blend-mode|will-change/.test(fx)) out.push("filter / blend / will-change");
  for (const rule of fx.replace(/@keyframes[\s\S]*?\}\s*\}/g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = rule[1] ?? "";
    if (/(^|[\s;])animation(-name)?\s*:(?!\s*none)/.test(rule[2] ?? "") && !/\.fz-fx\.is-on/.test(sel)) {
      out.push(`animation attached before .is-on: ${sel.trim().split("\n").pop()}`);
    }
  }
  return out;
}

describe("the brick hero is light", () => {
  it("only transform and opacity animate, no filter / blend / will-change, nothing before the page has opened", () => {
    const fx = block(css);
    expect(fx.length).toBeGreaterThan(1000);
    expect(heavy(fx)).toEqual([]);
  });

  it("teeth: a blur, an animated box-shadow, will-change, or an animation from first paint are caught", () => {
    const fx = block(css);
    expect(heavy(fx + "\n.fz-fx__x { filter: blur(46px); }")).not.toEqual([]);
    expect(heavy(fx + "\n@keyframes bad { to { box-shadow: 0 0 9px red; } }")).not.toEqual([]);
    expect(heavy(fx + "\n.fz-fx__x { will-change: transform; }")).not.toEqual([]);
    expect(heavy(fx + "\n.fz-fx__x {\n  animation: fz-fx-push 6s infinite;\n}")).not.toEqual([]);
  });

  it("only the bricks near the light's path move — the rest are drawn once", () => {
    const { bricks } = buildWall(390, 440);
    const live = bricks.filter((b) => b.live);
    expect(bricks.length).toBeGreaterThan(80);
    expect(live.length).toBeGreaterThan(10);
    // far fewer than the design file's "every brick animates"
    expect(live.length).toBeLessThan(bricks.length * 0.45);
    // the same wall on every visit (no randomness)
    expect(buildWall(390, 440)).toEqual(buildWall(390, 440));
    // teeth: a band wide enough to take every brick would fail the bound above
    expect(BAND).toBeLessThan(120);
    const ui = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    expect(ui).toContain('`<i class="is-live" style=');
    expect(css).toMatch(/\.fz-fx\.is-on \.fz-fx__wall > \.is-live \{\s*animation: fz-fx-push 6s/);
  });

  it("starts after load and an idle moment, pauses off screen, stands still for Reduce Motion or Data Saver", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    expect(c).toContain('if (document.readyState === "complete") start();');
    expect(c).toContain('else window.addEventListener("load", start, { once: true });');
    expect(c).toContain("idle = ric(turnOn, { timeout: 1500 });");
    expect(c).toContain('el.classList.toggle("is-paused", !e?.isIntersecting)');
    expect(c).toContain('const still = !!nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches;');
    expect(css).toMatch(/\.fz-fx\.is-paused \*,\s*\.fz-fx\.is-paused \*::after \{\s*animation-play-state: paused !important;/);
  });

  it("the words over it are white, the bar's icons white while over it — and the hero is on both pages", () => {
    expect(css).toMatch(/:is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-h1 \{\s*color: #fff;/);
    expect(css).toMatch(/html:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) :is\(\.fz-cover-bar, \[data-app-topbar\]\) :is\(\.text-frenz-ink, \.text-foreground\) \{\s*color: #fff;/);
    // the design's phone sizes, its 34 px gap above the paste box, and its header tints (owner: "exactly like that")
    expect(css).toMatch(/\.fz-hero-h1 \{\s*font-size: 42px;\s*line-height: 1\.04;\s*letter-spacing: -1\.2px;/);
    expect(css).toMatch(/\.fz-hero-lede \{\s*margin-top: 16px;\s*font-size: 16\.5px;\s*line-height: 1\.55;/);
    expect(css).toMatch(/:has\(> \.fz-fx\) #download \{\s*margin-top: 34px;/);
    expect(css).toMatch(/a\[aria-label="My ads"\] svg\.text-frenz-ink \{\s*color: #c4b5fd;/);
    expect(css).toMatch(/a\[aria-label="Frenz Coin wallet"\] svg\.text-frenz-ink \{\s*color: #a5b4fc;/);
    const hero = readFileSync("features/downloads/home-screen.tsx", "utf8");
    for (const k of ["fz-hero-h1", "fz-hero-accent", "fz-hero-lede", "fz-hero-strong"]) expect(hero).toContain(k);
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).toMatch(/<div className="fz-cover-top relative isolate[^"]*">\s*<HeroFx \/>\s*<SiteHeader landing cover \/>/);
    expect(readFileSync("features/downloads/downloads-page.tsx", "utf8")).toMatch(/<HeroFx \/>\s*<HomeHero \/>/);
  });
});
