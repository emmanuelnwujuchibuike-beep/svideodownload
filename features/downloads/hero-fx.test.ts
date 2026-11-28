import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BD, BH, BW, frontAt, LOOK, lin, roundedBox, SOFTWARE_RENDERER, viewHalfWidth, visibleBricks, wallBricks } from "./hero-3d";

/*
  Owner, 2026-11-28 (design/frenzsave-hero-bricks-3d.html): "I want everything exactly, on dark mode it should be dark
  but same design and animation, it must be as 3d and realistic as in the reference but it should never over heat on
  small device or cause load or slow the page speed".
*/
const css = readFileSync("app/globals.css", "utf8");
const block = (src: string) => {
  const from = src.indexOf("/* ── THE 3D BRICK HERO");
  const to = src.indexOf("/* where the brick hero is drawn it IS the top of the page", from);
  return src.slice(from, to);
};
const fx = readFileSync("features/downloads/hero-fx.tsx", "utf8");
const gl = readFileSync("features/downloads/hero-3d.ts", "utf8");

/** What would make the hero heavy at first paint: any CSS animation, a filter / blend / will-change. */
function heavy(src: string): string[] {
  const out: string[] = [];
  const s = src.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/@keyframes|animation\s*:/.test(s)) out.push("a CSS animation");
  if (/filter\s*:|backdrop-filter|mix-blend-mode|will-change/.test(s)) out.push("filter / blend / will-change");
  return out;
}

describe("the 3D brick hero is the reference's scene", () => {
  it("the reference's wall: 1 × 0.46 × 0.42 rounded bricks, running bond, the same ripple fronts", () => {
    expect([BW, BH, BD]).toEqual([1.0, 0.46, 0.42]);
    const all = wallBricks();
    // 20 rows of 12–13 bricks, alternate rows offset by half a brick
    expect(all.length).toBeGreaterThan(230);
    expect(all.length).toBeLessThan(270);
    const rows = [...new Set(all.map((b) => b.y.toFixed(3)))];
    expect(rows.length).toBe(20);
    const xs = (y: string) => all.filter((b) => b.y.toFixed(3) === y).map((b) => b.x);
    expect(Math.abs((xs(rows[0]!)[0]! - xs(rows[1]!)[0]!) % 1.075)).toBeCloseTo(0.5375, 3);
    // the ripple: two fronts half a period apart, from -0.6 out to 7.4 every 6 s
    expect(frontAt(0, 0)).toBeCloseTo(-0.6);
    expect(frontAt(3, 0)).toBeCloseTo(3.4);
    expect(frontAt(0, 0.5)).toBeCloseTo(3.4);
    // the same wall every visit
    expect(wallBricks()).toEqual(wallBricks());
    // the shaders carry the reference's ripple, lift and tilt, and its lights
    expect(gl).toContain("return cos(u * 3.4) * exp(-k * k) * min(1.0, (f + 0.6) / 0.8) / (1.0 + 0.32 * max(f, 0.0));");
    expect(gl).toContain("float lift = (h > 0.0 ? h * 0.85 : h * 0.28) * amp;");
    expect(gl).toContain("mat3 R = rx(n.y * slope * 0.5) * ry(-n.x * slope * 0.5) * rz((aInst.w - 0.5) * 0.08 * bump);");
    expect(LOOK.light).toEqual(expect.objectContaining({ mortar: "#d9d1f7", glow: "#8d6bff", brickA: "#c7b8ff", brickB: "#b3cbff", key: 2.1, hemi: 1.0 }));
  });

  it("real 3D bricks: a rounded box whose every vertex lies on the rounded surface", () => {
    const box = roundedBox(BW, BH, BD, 0.06, 2);
    expect(box.pos.length).toBe(box.nor.length);
    // the corner of the bounding box is cut by the rounding — no vertex reaches it
    let maxX = 0;
    for (let i = 0; i < box.pos.length; i += 3) maxX = Math.max(maxX, Math.abs(box.pos[i]!));
    expect(maxX).toBeCloseTo(0.5, 5);
    for (let i = 0; i < box.nor.length; i += 3) expect(Math.hypot(box.nor[i]!, box.nor[i + 1]!, box.nor[i + 2]!)).toBeCloseTo(1, 5);
    // no back face (nobody sees it): no vertex with a normal pointing straight into the wall
    for (let i = 2; i < box.nor.length; i += 3) expect(box.nor[i]!).toBeGreaterThan(-0.9);
  });

  it("the dark theme is the same design, darker — every colour a darker shade", () => {
    const L = (hex: string) => lin(hex).reduce((a, b) => a + b, 0);
    for (const k of ["mortar", "brickA", "brickB", "ground"] as const) expect(L(LOOK.dark[k]), k).toBeLessThan(L(LOOK.light[k]));
    expect(Object.keys(LOOK.dark).sort()).toEqual(Object.keys(LOOK.light).sort());
    expect(css).toMatch(/\.dark \.fz-fx \{\s*background: linear-gradient\(135deg, #1b1240, #131a42\);/);
    expect(fx).toContain('dark: root.classList.contains("dark"),');
    expect(fx).toContain('const mo = new MutationObserver(() => handle?.setDark(root.classList.contains("dark")));');
  });
});

describe("the 3D brick hero never heats a phone or slows the page", () => {
  it("first paint is still CSS: no animation, no filter / blend / will-change", () => {
    const b = block(css);
    expect(b.length).toBeGreaterThan(1000);
    expect(heavy(b)).toEqual([]);
    expect(b).toMatch(/\.fz-fx \{[^}]*background: linear-gradient\(135deg, #e7e1fb, #e1e8fb\);/);
    expect(b).toMatch(/\.fz-fx \{[^}]*contain: strict;/);
  });

  it("teeth: a CSS animation or a blur in the hero is caught", () => {
    const b = block(css);
    expect(heavy(b + "\n.fz-fx__x { filter: blur(46px); }")).not.toEqual([]);
    expect(heavy(b + "\n@keyframes bad { to { opacity: 0; } }")).not.toEqual([]);
    expect(heavy(b + "\n.fz-fx__x { will-change: transform; }")).not.toEqual([]);
  });

  it("no 3D library: the wall is its own lazy chunk, fetched only after load and an idle moment", () => {
    // never three.js (or any package) — a hand-written WebGL2 renderer
    expect(gl).not.toMatch(/^\s*import\s/m);
    expect(fx).not.toMatch(/from\s+["']three/);
    // hero-fx imports it lazily, never statically (a static import would put it in the page's first scripts)
    expect(fx).toContain('void import("./hero-3d")');
    expect(fx).not.toMatch(/^import[^;]*hero-3d/m);
    expect(fx).toContain('if (document.readyState === "complete") start();');
    expect(fx).toContain('else window.addEventListener("load", start, { once: true });');
    expect(fx).toContain("idle = ric(turnOn, { timeout: 1500 });");
  });

  it("the motion runs on the GPU: per frame the CPU sets a few numbers and draws twice — no per-brick work", () => {
    const frame = gl.slice(gl.indexOf("const frame = (t: number) => {"), gl.indexOf("const t0 = performance.now();"));
    expect(frame.length).toBeGreaterThan(200);
    expect(frame).not.toMatch(/for\s*\(|forEach|\.map\(|bufferData|new Float32Array/);
    expect(frame.match(/gl\.draw\w+\(/g)).toHaveLength(2);
    expect(frame).toContain("gl.drawElementsInstanced(");
    // no shadow-map pass: shadows are traced against the known wall layout in the shaders
    expect(gl).not.toMatch(/createFramebuffer|DEPTH_COMPONENT/);
    // teeth: a per-brick loop in the frame would be caught
    expect(`${frame} for (let i = 0; i < count; i++) {}`).toMatch(/for\s*\(/);
  });

  it("30 fps and a 1.5× pixel cap on touch devices; it stops off screen and in a background tab", () => {
    expect(gl).toContain("const frameMs = coarse ? 1000 / 30 - 2 : 1000 / 60 - 2;");
    expect(gl).toContain("const dprCap = coarse ? 1.5 : 1.75;");
    expect(gl).toContain('powerPreference: "low-power"');
    expect(gl).toContain("if (destroyed || tired || !visible || document.hidden) return;");
    expect(gl).toContain("visible = !!e?.isIntersecting;");
    // shaders compile off the main thread where the browser can
    expect(gl).toContain('gl.getExtension("KHR_parallel_shader_compile")');
  });

  it("🔴 no GPU, no wall: a software renderer (how Lighthouse / PageSpeed run) is refused — measured 1 s + 390 ms a frame", () => {
    expect(gl).toContain("failIfMajorPerformanceCaveat: true,");
    expect(gl).toContain("if (softwareRenderer(gl)) {");
    for (const name of ["Google SwiftShader", "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", "llvmpipe (LLVM 15.0.7, 256 bits)", "Microsoft Basic Render Driver"]) {
      expect(SOFTWARE_RENDERER.test(name), name).toBe(true);
    }
    // teeth: real GPUs pass
    for (const name of ["ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)", "Apple GPU", "Adreno (TM) 610", "Mali-G52"]) {
      expect(SOFTWARE_RENDERER.test(name), name).toBe(false);
    }
  });

  it("a device that cannot hold the frame rate stops on a still wall; the per-frame uniforms are looked up once", () => {
    expect(gl).toContain("if (late > drawn * 0.6) tired = true;");
    expect(gl).toContain("if (destroyed || tired || !visible || document.hidden) return;");
    const frame = gl.slice(gl.indexOf("const frame = (t: number) => {"), gl.indexOf("const t0 = performance.now();"));
    expect(frame).not.toContain("getUniformLocation");
    expect(frame).not.toMatch(/\bU\(/);
    // the start-up is split: the first frame runs in its own task
    expect(gl).toContain("window.setTimeout(first, 0);");
  });

  it("only what the camera sees is drawn — a phone draws about half the wall", () => {
    const phone = visibleBricks(390 / 420);
    expect(phone.length).toBeLessThan(wallBricks().length * 0.75);
    expect(phone.length).toBeGreaterThan(80);
    // a wide desktop is bricks edge to edge — the wall grows past the reference's 11 columns
    const wide = visibleBricks(1440 / 420);
    expect(Math.max(...wide.map((b) => b.x))).toBeGreaterThan(viewHalfWidth(1440 / 420) - 1.2);
  });

  it("Reduce Motion, Data Saver and low-memory devices get one still frame", () => {
    expect(fx).toContain('window.matchMedia("(prefers-reduced-motion: reduce)").matches ||');
    expect(fx).toContain("!!nav.connection?.saveData ||");
    expect(fx).toContain('(typeof nav.deviceMemory === "number" && nav.deviceMemory < 2) ||');
    expect(gl).toContain("if (!ready || opts.still || tired || raf || destroyed || !visible || document.hidden) return;");
  });
});

describe("the words and the header are the design's, in both themes", () => {
  it("light: near-black words, violet → blue accent, black header icons, the blue → violet wordmark", () => {
    expect(css).toMatch(/:is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-h1 \{\s*color: #0b0b12;\s*font-weight: 900;/);
    expect(css).toMatch(/\.fz-hero-accent \{\s*background-image: linear-gradient\(95deg, #5a22e6, #3550f5\);/);
    expect(css).toMatch(/\.fz-hero-lede \{\s*color: #1d1d30;\s*font-weight: 600;/);
    expect(css).toMatch(/html:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) :is\(\.fz-cover-bar, \[data-app-topbar\]\) :is\(\.text-frenz-ink, \.text-foreground\) \{\s*color: #0f0f16;/);
    expect(css).toMatch(/\.frenz-wordmark-edge \{\s*-webkit-text-stroke: 0;\s*background-image: linear-gradient\(90deg, #4f5bf0, #7c3aed\);/);
    expect(css).toMatch(/a\[aria-label="My ads"\] svg\.text-frenz-ink \{\s*color: #7c3aed;/);
    expect(css).toMatch(/a\[aria-label="Frenz Coin wallet"\] svg\.text-frenz-ink \{\s*color: #4f5bf0;/);
    // the design's phone sizes and its 34 px gap above the paste box
    expect(css).toMatch(/\.fz-hero-h1 \{\s*font-size: clamp\(34px, 11\.2vw, 46px\);\s*line-height: 1\.02;\s*letter-spacing: -0\.022em;/);
    expect(css).toMatch(/\.fz-hero-lede \{\s*margin-top: 16px;\s*font-size: 17px;\s*line-height: 1\.55;/);
    expect(css).toMatch(/:has\(> \.fz-fx\) #download \{\s*margin-top: 34px;/);
  });

  it("dark: white words and icons, the lilac accent", () => {
    expect(css).toMatch(/\.dark :is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-h1 \{\s*color: #fff;/);
    expect(css).toMatch(/\.dark :is\(\.fz-cover-top, \.fz-cover-page\):has\(> \.fz-fx\) \.fz-hero-accent \{\s*background-image: linear-gradient\(95deg, #c8a8ff, #8ab4ff\);/);
    expect(css).toMatch(/html\.dark:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) :is\(\.fz-cover-bar, \[data-app-topbar\]\) :is\(\.text-frenz-ink, \.text-foreground\) \{\s*color: #fff;/);
  });

  it("the hero is on both pages", () => {
    const hero = readFileSync("features/downloads/home-screen.tsx", "utf8");
    for (const k of ["fz-hero-h1", "fz-hero-accent", "fz-hero-lede", "fz-hero-strong"]) expect(hero).toContain(k);
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).toMatch(/<div className="fz-cover-top relative isolate[^"]*">\s*<HeroFx \/>\s*<SiteHeader landing cover \/>/);
    expect(readFileSync("features/downloads/downloads-page.tsx", "utf8")).toMatch(/<HeroFx \/>\s*<HomeHero \/>/);
  });
});
