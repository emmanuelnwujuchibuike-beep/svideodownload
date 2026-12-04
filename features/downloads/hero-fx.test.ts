import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { HORIZON_BELOW_LEDE, HORIZON_BELOW_LEDE_WIDE, RIBBON_BELOW_LEDE, RIBBON_BELOW_LEDE_WIDE, SOFTWARE_RENDERER, STILL_T, WAVE_FS } from "./hero-wave";

/*
  Owner, 2026-11-29 (design/frenzsave-hero-wave.html): "remove the brick hero animation and replace with the wave hero
  animation exactly … it should fade in smoothly without much notice and without consuming gpu" — and the paste box
  stays where it is ("keep box fixed"). Earlier rules still hold: "never over heat on small device or cause load or slow
  the page speed", "nothing must run when user is not in the page".
*/
const css = readFileSync("app/globals.css", "utf8");
const block = (src: string) => src.slice(src.indexOf("/* ── THE HERO: THE SOUND WAVE AND THE ROBOT"), src.indexOf("/* ── THE ROBOT'S TURN"));
const fx = readFileSync("features/downloads/hero-fx.tsx", "utf8");
const wave = readFileSync("features/downloads/hero-wave.ts", "utf8");
const design = readFileSync("design/frenzsave-hero-wave.html", "utf8");
const read = (f: string) => readFileSync(f, "utf8");

/** What would make the hero heavy at first paint: any CSS animation, a filter / blend / will-change. */
function heavy(src: string): string[] {
  const out: string[] = [];
  const s = src.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@keyframes|animation\s*:/.test(s)) out.push("a CSS animation");
  if (/filter\s*:|backdrop-filter|mix-blend-mode|will-change/.test(s)) out.push("filter / blend / will-change");
  return out;
}

describe("the wave hero is the design's scene, exactly", () => {
  it("every line of the design's shader is in ours (only the GLSL version differs)", () => {
    const lines = [...design.matchAll(/^\s*'(.*)',?\s*(?:\/\*.*\*\/)?\s*$/gm)].map((m) => m[1]!.trim()).filter((l) => l.length > 8);
    expect(lines.length).toBeGreaterThan(40);
    const ours = WAVE_FS.replace(/\s+/g, "");
    const skip = /gl_FragColor|precision highp float;uniform/;
    for (const l of lines.filter((x) => !skip.test(x))) expect(ours, l).toContain(l.replace(/\s+/g, ""));
    // the output line, as GLSL ES 3.0
    expect(WAVE_FS).toContain("o=vec4(col,1.);");
    // 🔴 nothing added at the top (owner, 2026-11-29: "a dark purple at the top … the reference file doesn't have any") —
    // the header and the status-bar strip are see-through over the hero, so the sky needs no flattened band to meet them
    expect(WAVE_FS).not.toMatch(/uniform float E|1\.-E-F/);
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toContain("html:not([data-cover-scrolled]) body:has(.fz-fx) :is(.fz-cover-bar, [data-app-topbar], [data-app-topbar-strip]) {\n  background-color: transparent;\n  background-image: none;\n}");
    expect(css).not.toContain("--fz-top");
    expect(css).not.toContain(".fz-fx__robo::after");
    expect(read("features/downloads/hero-wave.ts")).not.toContain("barPx");
    expect(read("features/downloads/hero-rotation.ts")).toContain('return k === "wave" ? "#140a38"');
    expect([0.08, 0.04, 0.22].map((c) => Math.round(c * 255).toString(16).padStart(2, "0")).join("")).toBe("140a38");
    // teeth: a changed number is caught
    expect(ours).not.toContain("hw=S*(.47*pow(1.-smoothstep(0.,.86,x),1.35)");
  });

  it("no library: one fragment shader and one draw call, nothing uploaded per frame", () => {
    expect(wave).not.toMatch(/^\s*import\s/m);
    const frame = wave.slice(wave.indexOf("const frame = (t: number) => {"), wave.indexOf("const t0 = performance.now();"));
    expect(frame.match(/gl\.draw\w+\(/g)).toHaveLength(1);
    expect(frame).not.toMatch(/bufferData|texImage2D|getUniformLocation|createBuffer|for\s*\(|forEach/);
    expect(wave).not.toMatch(/createTexture|createFramebuffer/);
    // teeth
    expect(`${frame} gl.texImage2D(0)`).toMatch(/texImage2D/);
  });

  it("the paste box stays put: the ribbons flow up under the headline, the horizon between the lede and the box", () => {
    // owner, 2026-11-29: "take the wave animation up from the paste box … up more under the hero text"
    expect(RIBBON_BELOW_LEDE).toBeLessThan(0);
    expect(HORIZON_BELOW_LEDE).toBeGreaterThan(0);
    expect(HORIZON_BELOW_LEDE).toBeLessThan(34); // above the paste box (34 px under the lede)
    // a laptop: the box is only the middle column, so the ribbons ride just above it and show beside it
    expect(RIBBON_BELOW_LEDE_WIDE).toBeGreaterThan(0);
    expect(HORIZON_BELOW_LEDE_WIDE).toBeGreaterThan(RIBBON_BELOW_LEDE_WIDE);
    expect(css).toMatch(/:has\(> \.fz-fx\) #download \{\s*margin-top: 34px;/);
    expect(STILL_T).toBe(2.0);
  });
});

describe("the wave never heats a phone and nothing runs when nobody is looking", () => {
  it("first paint is still CSS in the wave's own sky colours: no animation, no filter / blend / will-change", () => {
    const b = block(css);
    expect(b.length).toBeGreaterThan(2000);
    expect(heavy(b)).toEqual([]);
    expect(b).toMatch(/\.fz-fx \{[^}]*background: linear-gradient\(180deg, #140a38 0%/);
    expect(b).toMatch(/\.fz-fx \{[^}]*contain: strict;/);
    // it fades in, slowly, over a ground of its own colour
    expect(b).toMatch(/\.fz-fx > canvas \{[^}]*opacity: 0;\s*transition: opacity var\(--fz-turn\) ease-in-out;/);
    // ONE clock for a whole turn (owner, 2026-11-29: "the header and safe area changes faster than the hero"): every
    // transition in the hero and robot blocks is --fz-turn, the same as the JS turn timing
    const hero = css.slice(css.indexOf("/* ONE turn, one clock"), css.indexOf("/* on /downloads the page box starts below"));
    const transitions = [...hero.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]!);
    expect(transitions.length).toBeGreaterThanOrEqual(8);
    for (const t of transitions) for (const part of t.split(",")) expect(part.trim(), t).toMatch(/var\(--fz-turn\) ease-in-out$/);
    expect(css).toContain("--fz-turn: 1.2s;");
    expect(readFileSync("features/downloads/hero-rotation.ts", "utf8")).toContain("export const HERO_FADE_MS = 1200;");
    // only theme-color follows a turn, once, half-way through the fade — no frame-by-frame colour walk
    expect(fx).toContain("themeAt = window.setTimeout(() => paintThemeColour(document, next, dark()), THEME_AT_MS);");
    expect(fx).not.toMatch(/tweenTopColour|setTopColour|--fz-top/);
    expect(readFileSync("features/downloads/hero-rotation.ts", "utf8")).toContain("export const THEME_AT_MS = HERO_FADE_MS / 2;");
  });

  it("teeth: a CSS animation or a blur in the hero is caught", () => {
    const b = block(css);
    expect(heavy(b + "\n.fz-fx__x { filter: blur(46px); }")).not.toEqual([]);
    expect(heavy(b + "\n@keyframes bad { to { opacity: 0; } }")).not.toEqual([]);
  });

  it("a lazy chunk, fetched only after load and an idle moment", () => {
    expect(fx).toContain('import("./hero-wave")');
    expect(fx).not.toMatch(/^import[^;]*hero-wave/m);
    expect(fx).toContain('if (document.readyState === "complete") start();');
    expect(fx).toContain('else window.addEventListener("load", start, { once: true });');
    expect(fx).toContain("idle = ric(turnOn, { timeout: 1500 });");
  });

  it("30 fps and a capped pixel density on touch (1.25×); low-power; no antialias, depth or alpha", () => {
    // 2026-12-01: the Frenz AI welcome hero asks for a CALM version (20 fps, half speed, 1x) — the landing's default is untouched
    expect(wave).toContain("const frameMs = calm ? 1000 / 20 - 2 : coarse ? 1000 / 30 - 2 : 1000 / 60 - 2;");
    expect(wave).toContain("const dprCap = calm ? 1 : coarse ? 1.25 : 1.5;");
    expect(wave).toContain("const speed = calm ? 0.45 : 1;");
    // 2026-12-02 (owner: "make this wave hero a bit dark … less noisy, more professional, just like the AI hero"): the landing /
    // Download wave takes the same calm path and the same half strength
    expect(fx).toContain("calm: true,");
    expect(readFileSync("app/globals.css", "utf8")).toMatch(/\.fz-fx\.is-on > canvas \{[^}]*opacity: 0\.5;/);
    expect(readFileSync("features/ai/design/ai-wave-bg.tsx", "utf8")).toContain("calm: true,");
    expect(wave).toContain('powerPreference: "low-power"');
    expect(wave).toMatch(/antialias: false,\s*alpha: false,\s*depth: false,/);
  });

  it("it draws only on its turn, on screen and in a visible tab; a device that cannot keep up stops it", () => {
    expect(wave).toContain("if (destroyed || tired || !active || !visible || document.hidden) return;");
    expect(wave).toContain("if (!ready || opts.still || tired || raf || destroyed || !active || !visible || document.hidden) return;");
    expect(wave).toContain("if (late > drawn * 0.6) tired = true;");
    expect(wave).toContain("window.setTimeout(first, 0);");
  });

  it("🔴 no GPU, no wave: a software renderer is refused", () => {
    expect(wave).toContain("failIfMajorPerformanceCaveat: true,");
    for (const n of ["Google SwiftShader", "llvmpipe (LLVM 15.0.7, 256 bits)", "Microsoft Basic Render Driver"]) expect(SOFTWARE_RENDERER.test(n), n).toBe(true);
    for (const n of ["ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", "Apple GPU", "Adreno (TM) 610", "Mali-G52"]) expect(SOFTWARE_RENDERER.test(n), n).toBe(false);
  });

  it("Reduce Motion, Data Saver and low-memory devices get one still frame and no turns", () => {
    // the check lives in its own tiny module (2026-12-01) so the AI hero does not pull in the whole landing hero
    const still = readFileSync("features/downloads/hero-still.ts", "utf8");
    expect(still).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches ||');
    expect(still).toContain("!!nav.connection?.saveData ||");
    expect(fx).toContain('import { wantsStill } from "./hero-still";');
    expect(readFileSync("features/ai/design/ai-wave-bg.tsx", "utf8")).not.toContain("hero-fx");
    expect(fx).toContain("let stopped = still;");
  });

  it("the brick wall is gone", () => {
    expect(fx).not.toMatch(/hero-3d|mountBrickWall/);
    expect(css).not.toMatch(/fz-fx__veil|THE 3D BRICK HERO/);
  });
});

describe("the words and the header follow the hero on screen", () => {
  it("the wave's: white headline, lilac → blue accent, soft light lede, white header, pale wordmark", () => {
    expect(css).toMatch(/:is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-h1 \{\s*color: #fff;\s*font-weight: 900;/);
    expect(css).toMatch(/\.fz-hero-accent \{\s*background-image: linear-gradient\(95deg, #c9b2ff, #9fbaff\);/);
    expect(css).toMatch(/\.fz-hero-lede \{\s*color: rgb\(232 226 255 \/ 0\.82\);/);
    expect(css).toMatch(/html:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) \.frenz-wordmark-edge \{\s*-webkit-text-stroke: 0;\s*background-image: linear-gradient\(90deg, #d9d2ff, #b9c8ff\);/);
  });

  it("the robot's: near-black words and icons (light), white (dark), its blue → violet wordmark", () => {
    expect(css).toMatch(/\.fz-hero-r \{\s*color: #0b0b12;/);
    expect(css).toMatch(/\.fz-hero-r \.fz-hero-accent \{\s*background-image: linear-gradient\(95deg, #5a22e6, #3550f5\);/);
    expect(css).toMatch(/html\[data-hero="robot"\]:not\(\.dark\):not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) \.frenz-wordmark-edge \{\s*background-image: linear-gradient\(90deg, #4f5bf0, #7c3aed\);/);
    expect(css).toMatch(/\.dark :is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-r \{\s*color: #fff;/);
  });

  it("🔴 nothing on a turn changes a size: the lede keeps one weight in both heroes", () => {
    const robotLede = css.match(/html\[data-hero="robot"\]:not\(\.dark\) [^{]*\.fz-hero-lede \{([^}]*)\}/)?.[1] ?? "";
    expect(robotLede).toContain("color: #1d1d30;");
    expect(robotLede).not.toMatch(/font-weight|font-size|line-height|letter-spacing/);
  });

  it("the hero is on both pages", () => {
    const hero = readFileSync("features/downloads/home-screen.tsx", "utf8");
    for (const k of ["fz-hero-h1", "fz-hero-accent", "fz-hero-lede", "fz-hero-strong", "fz-hero-words", "fz-robot"]) expect(hero).toContain(k);
    // 2026-12-04: the hero layer may carry the hero videos (features/hero-video) — the order is what is guarded
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).toMatch(/<div className="fz-cover-top relative isolate[^"]*">\s*<HeroFx(?: video=\{heroVideo\})? \/>\s*<SiteHeader landing cover \/>/);
    expect(readFileSync("features/downloads/downloads-page.tsx", "utf8")).toMatch(/<HeroFx(?: video=\{heroVideo \?\? undefined\})? \/>\s*\{heroVideo \? \([\s\S]{0,900}?<HomeHero \/>[\s\S]{0,200}?\) : \(\s*<HomeHero \/>/);
  });
});
