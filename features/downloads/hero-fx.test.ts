import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BAND, buildWall, pushKeyframes, SHADE, SPILL } from "./hero-fx";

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
    // a per-keyframe easing is how the motion feels weighty — it is not an animated property
    for (const p of props) if (p !== "transform" && p !== "opacity" && p !== "animation-timing-function") out.push(`${m[1]} animates ${p}`);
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

  it("realistic, still light (owner, 2026-11-28: \"it looks like cartoon\"): textured 3D bricks, a gradient shadow — no blur", () => {
    const fx = block(css);
    // clay texture on the face, a wall with depth, weighty 3D lift
    expect(fx).toMatch(/\.fz-fx__wall > i > b \{[^}]*var\(--tex\) var\(--tx\) var\(--ty\) \/ 120px 120px/);
    expect(fx).toMatch(/\.fz-fx__wall \{[^}]*perspective: 520px;/);
    // the weighty lift: rises 22 px toward you, tilts, lands below the wall and bounces — resolved numbers only
    const lift = buildWall(390, 440).bricks.find((b) => b.live)!.live!;
    const kf = pushKeyframes(lift);
    expect(kf.map((k) => k.offset)).toEqual([0, 0.06, 0.1, 0.15, 0.185, 0.22, 0.25, 1]);
    expect(String(kf[2]!.transform)).toMatch(/^translate3d\(-?[\d.]+px, -?[\d.]+px, 22px\) rotateX\(-?[\d.]+deg\)/);
    for (const k of [...kf, ...SPILL, ...SHADE]) expect(JSON.stringify(k)).not.toContain("var(");
    // the contact shadow is a radial gradient, never filter: blur (the design file's)
    expect(fx).toMatch(/\.fz-fx__wall > \.is-live::before \{[^}]*background: radial-gradient\(closest-side, rgb\(5 2 15/);
    expect(fx.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/filter:\s*blur/);
    // every brick carries its own tone, hue and texture offset; a live one its tilt away from the light
    const { bricks } = buildWall(390, 440);
    const live = bricks.find((b) => b.live);
    expect(live?.live).toEqual(expect.objectContaining({ rx: expect.any(Number), ry: expect.any(Number), rz: expect.any(Number) }));
    expect(new Set(bricks.map((b) => b.hu)).size).toBeGreaterThan(5);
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
    expect(ui).toContain(`return \`<i\${b.live && !still ? ' class="is-live"' : ""} style="\${face}"><b></b></i>\`;`);
    expect(ui).toContain("anims.push(node.animate(pushKeyframes(b.live), o));");
  });

  it("starts after load and an idle moment, pauses off screen, stands still for Reduce Motion or Data Saver", () => {
    const c = readFileSync("features/downloads/hero-fx.tsx", "utf8");
    expect(c).toContain('if (document.readyState === "complete") start();');
    expect(c).toContain('else window.addEventListener("load", start, { once: true });');
    expect(c).toContain("idle = ric(turnOn, { timeout: 1500 });");
    // off screen, every running animation pauses; back on screen, it plays
    expect(c).toContain("for (const a of anims) (visible ? a.play() : a.pause());");
    expect(c).toContain("if (still) return;");
    expect(c).toContain('const still = !!nav.connection?.saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches;');
  });

  it("🔴 no CSS keyframe in the hero reads var() — measured: that kept the landing's main thread rendering frames", () => {
    const rules = block(css).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of rules.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)) expect(m[2], m[1]).not.toContain("var(");
    // and none is attached by CSS any more — the component starts them with element.animate()
    expect(rules).not.toMatch(/animation:\s*fz-fx-(push|spill|shade|travel)/);
    // teeth: a var()-keyframe would be caught
    expect([..."@keyframes x { to { transform: translate3d(var(--px), 0, 0); } }".matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)][0]![2]).toContain("var(");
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
