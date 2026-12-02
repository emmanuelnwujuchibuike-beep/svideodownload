import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { HERO_BOOT_JS, HERO_KEY, HERO_TURN_MS, heroOnScreen, otherHero, rememberNext, showHero } from "./hero-rotation";
import { buildRobot, capsule, LOOP, MATS, pose, roundedBox, SOFTWARE_RENDERER, torus } from "./hero-robot";

/*
  Owner, 2026-11-28 (design/frenzsave-hero-robot.html): "i dont want a replace rather i want them to rotate, the brick
  should play for 10s and then the robot hero for 10s. users who entered before and saw the brick, next they enter it
  should be the robot … the robot hero texts seems too spacious and big, the hero text length of the robot hero
  shouldnt exceed the hero length of the brick" — and "nothing must overheat on small phones and nothing must run when
  user is not in the page".
*/
const css = readFileSync("app/globals.css", "utf8");
const robotSrc = readFileSync("features/downloads/hero-robot.ts", "utf8");
const fx = readFileSync("features/downloads/hero-fx.tsx", "utf8");
const hero = readFileSync("features/downloads/home-screen.tsx", "utf8");
const robotCss = css.slice(css.indexOf("/* ── THE ROBOT'S TURN"), css.indexOf("/* on /downloads the page box starts below the shell's bar"));

class Store {
  m = new Map<string, string>();
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}
class Root {
  a = new Map<string, string>();
  getAttribute(n: string) {
    return this.a.get(n) ?? null;
  }
  setAttribute(n: string, v: string) {
    this.a.set(n, v);
  }
  removeAttribute(n: string) {
    this.a.delete(n);
  }
}

describe("the wave and the robot take turns, and the next visit opens with the other", () => {
  it("10 s each; a hero shown saves the OTHER as the next visit's at once", () => {
    expect(HERO_TURN_MS).toBe(10_000);
    const root = new Root();
    const store = new Store();
    showHero(root, store, "wave");
    expect(root.getAttribute("data-hero")).toBeNull();
    expect(store.m.get(HERO_KEY)).toBe("robot");
    showHero(root, store, "robot");
    expect(root.getAttribute("data-hero")).toBe("robot");
    expect(store.m.get(HERO_KEY)).toBe("wave");
    expect(heroOnScreen(root)).toBe("robot");
    expect(otherHero("robot")).toBe("wave");
  });

  it("the boot script in <head> opens a robot visit with the robot, before the first paint", () => {
    const ran = (stored: string | null) => {
      const root = new Root();
      new Function("localStorage", "document", HERO_BOOT_JS)({ getItem: () => stored }, { documentElement: root });
      return heroOnScreen(root);
    };
    expect(ran("robot")).toBe("robot");
    expect(ran("wave")).toBe("wave");
    expect(ran(null)).toBe("wave");
    // a value saved by the brick-wall version opens with the wave
    expect(ran("brick")).toBe("wave");
    // the robot visit's status-bar colour is set before the first paint, from the same script
    const metas = [{ c: "#140a38", setAttribute(_: string, v: string) { this.c = v; } }, { c: "#140a38", setAttribute(_: string, v: string) { this.c = v; } }];
    const root = Object.assign(new Root(), { classList: { contains: () => false } });
    new Function("localStorage", "document", HERO_BOOT_JS)({ getItem: () => "robot" }, { documentElement: root, querySelectorAll: () => metas });
    expect(metas.map((m) => m.c)).toEqual(["#ffffff", "#ffffff"]);
    const darkRoot = Object.assign(new Root(), { classList: { contains: (c: string) => c === "dark" } });
    new Function("localStorage", "document", HERO_BOOT_JS)({ getItem: () => "robot" }, { documentElement: darkRoot, querySelectorAll: () => metas });
    expect(metas[0]!.c).toBe("#1d1446");
    // the same colours the robot's ground starts with (hero-rotation.ts heroTopColour)
    // the robot's hero is plain white with no lights (owner, 2026-12-02) — the gradient is on the page below it
    expect(css).toMatch(/\.fz-fx__robo \{[^}]*background: #ffffff;/);
    // the LAST rule for the lights is the one that wins — it must hide them (2026-12-02: an earlier display:none lost to a later
    // display:block and the lilac stayed). Teeth: every light-mode `.fz-fx__robo > b` rule after the last display:none is checked.
    const lightRules = [...css.matchAll(/(?:^|\n)\.fz-fx__robo > b \{([^}]*)\}/g)].map((m) => m[1]!);
    expect(lightRules.length).toBeGreaterThan(0);
    expect(lightRules.at(-1)).toMatch(/display: none;/);
    expect(lightRules.some((r) => /display: block;/.test(r))).toBe(false);
    expect(css).toMatch(/\.fz-cover-page::after \{[^}]*#ffffff 420px, #eef3ff 480px[^}]*#ece8ff 660px/);
    expect(css).toMatch(/\.dark \.fz-fx__robo \{\s*background: linear-gradient\(180deg, #1d1446 0%/);
    // storage that throws (private mode) never breaks the page
    expect(() => new Function("localStorage", "document", HERO_BOOT_JS)({ getItem: () => { throw new Error("denied"); } }, { documentElement: new Root() })).not.toThrow();
    expect(() => rememberNext({ setItem: () => { throw new Error("full"); } }, "robot")).not.toThrow();
    const layout = readFileSync("app/layout.tsx", "utf8");
    expect(layout).toContain("<script dangerouslySetInnerHTML={{ __html: HERO_BOOT_JS }} />");
    // in <head>, beside the theme's boot script
    expect(layout.indexOf("HERO_BOOT_JS }}")).toBeGreaterThan(layout.indexOf("<head>"));
    expect(layout.indexOf("HERO_BOOT_JS }}")).toBeLessThan(layout.indexOf("</head>"));
  });

  it("the visit's next hero is saved on arrival — before any scene loads — and at every turn", () => {
    const effect = fx.slice(fx.indexOf("useEffect(() => {"));
    expect(effect.indexOf("rememberNext(store, otherHero(cur));")).toBeGreaterThan(0);
    expect(effect.indexOf("rememberNext(store, otherHero(cur));")).toBeLessThan(effect.indexOf("const load ="));
    expect(fx).toContain("showHero(root, store, next);");
  });
});

describe("a turn never moves the page: the two word layouts share one box", () => {
  it("both words in one grid cell; a turn is only opacity", () => {
    expect(hero).toContain('<div className="fz-hero-words">');
    expect(hero).toContain('className="fz-hero-h1 fz-hero-b');
    expect(hero).toContain('<p aria-hidden="true" className="fz-hero-h1 fz-hero-r');
    expect(robotCss).toMatch(/\.fz-hero-words > \* \{\s*grid-area: 1 \/ 1;/);
    expect(robotCss).toMatch(/html\[data-hero="robot"\] [^{]*\.fz-hero-b \{\s*opacity: 0;\s*\}/);
    // the turn's own rules change nothing but opacity
    const turnRules = [...robotCss.matchAll(/html\[data-hero="robot"\][^{]*\{([^}]*)\}/g)].map((m) => m[1]!);
    expect(turnRules.length).toBeGreaterThan(3);
    for (const r of turnRules.filter((x) => !/animation/.test(x))) expect(r.trim(), r).toMatch(/^opacity: [01];$/);
  });

  it("the robot's three lines are no taller than the wave's two (0.72 × size × 0.944 line × 3 ≤ 1.02 × 2)", () => {
    expect(robotCss).toContain("font-size: calc(clamp(34px, 11.2vw, 46px) * 0.72);");
    expect(robotCss).toContain("font-size: calc(clamp(1.85rem, 9vw, 2.75rem) * 0.72);");
    expect(robotCss).toMatch(/\.fz-hero-r \{\s*opacity: 0;\s*line-height: 0\.944;/);
    expect(0.72 * 0.944 * 3).toBeLessThanOrEqual(1.02 * 2);
    // teeth: the design's own (1.02 line, full size) would be half again taller
    expect(1 * 1.02 * 3).toBeGreaterThan(1.02 * 2);
  });
});

describe("the robot is the design's, drawn without a library", () => {
  it("the reference's materials and shapes", () => {
    expect(MATS.shell).toEqual({ col: "#f7f5ff", rough: 0.22, metal: 0, coat: 1, coatRough: 0.08, env: 1.1 });
    expect(MATS.lilac.col).toBe("#9f82ff");
    expect(MATS.visor.col).toBe("#100c2c");
    expect(MATS.metal).toEqual(expect.objectContaining({ col: "#cbc3e6", metal: 1 }));
    // every generated surface is closed and its normals are unit length
    for (const g of [capsule(0.56, 0.42, 12, 36), torus(0.566, 0.045, 14, 64), roundedBox(1.36, 1.02, 1.0, 8, 0.34)]) {
      expect(g.pos.length).toBe(g.nor.length);
      expect(Math.max(...g.idx)).toBeLessThan(g.pos.length / 3);
      for (let i = 0; i < g.nor.length; i += 3) expect(Math.hypot(g.nor[i]!, g.nor[i + 1]!, g.nor[i + 2]!)).toBeCloseTo(1, 4);
    }
    // the head box spans the reference's 1.36 × 1.02 × 1.0
    const box = roundedBox(1.36, 1.02, 1.0, 8, 0.34);
    const xs = box.pos.filter((_, i) => i % 3 === 0);
    expect(Math.max(...xs)).toBeCloseTo(0.68, 5);
    expect(robotSrc).not.toMatch(/^\s*import\s/m);
    expect(robotSrc).not.toMatch(/three/i.test("") ? /x/ : /from\s+["']three/);
  });

  it("the reference's timeline: cards fly in, the ring fills, then 'Saved', the happy eyes and the sparkles", () => {
    expect(LOOP).toBe(6.4);
    const R = buildRobot();
    const at = (t: number) => pose(R, t);
    const s1 = at(1.0);
    expect(s1.done).toBe(false);
    expect(s1.progress).toBeGreaterThan(0);
    expect(R.cards[0]!.node.visible).toBe(true);
    expect(R.eyeL.visible).toBe(true);
    expect(R.hapL.visible).toBe(false);
    const s2 = at(4.2);
    expect(s2.done).toBe(true);
    expect(R.hapL.visible).toBe(true);
    expect(R.eyeL.visible).toBe(false);
    expect(R.sparks.some((s) => s.p.node.visible)).toBe(true);
    // a loop later, the same pose
    at(1.0 + LOOP);
    expect(R.cards[0]!.node.visible).toBe(true);
  });

  it("nothing is uploaded per frame: no textures, no buffers, no canvas — the screen and cards are drawn by the shader", () => {
    const frame = robotSrc.slice(robotSrc.indexOf("const frame = (T: number) => {"), robotSrc.indexOf("const t0 = performance.now();"));
    expect(frame.length).toBeGreaterThan(500);
    expect(frame).not.toMatch(/bufferData|texImage2D|texSubImage2D|getUniformLocation|createBuffer|getContext/);
    expect(robotSrc).not.toMatch(/createTexture|texImage2D|createFramebuffer|DEPTH_COMPONENT/);
    // teeth: an upload in the frame would be caught
    expect(`${frame} gl.texImage2D(0)`).toMatch(/texImage2D/);
  });
});

describe("the robot never heats a phone and nothing runs when nobody is looking", () => {
  it("30 fps and a 1.5× pixel cap on touch; low-power; its canvas is only the robot's box", () => {
    expect(robotSrc).toContain("const frameMs = coarse ? 1000 / 30 - 2 : 1000 / 60 - 2;");
    expect(robotSrc).toContain("const dprCap = coarse ? 1.5 : 2;");
    expect(robotSrc).toContain('powerPreference: "low-power"');
    expect(robotCss).toMatch(/\.fz-robot \{\s*position: absolute;[^}]*width: min\(46%, 6\.4em\);\s*height: 4\.2em;/);
  });

  it("no GPU, no robot: a software renderer is refused", () => {
    expect(robotSrc).toContain("failIfMajorPerformanceCaveat: true,");
    for (const n of ["Google SwiftShader", "llvmpipe (LLVM 15.0.7, 256 bits)", "Microsoft Basic Render Driver"]) expect(SOFTWARE_RENDERER.test(n), n).toBe(true);
    for (const n of ["Apple GPU", "Adreno (TM) 610", "Mali-G52"]) expect(SOFTWARE_RENDERER.test(n), n).toBe(false);
  });

  it("it draws only on its turn, on screen, in a visible tab; a device that cannot keep up stops it for good", () => {
    expect(robotSrc).toContain("if (destroyed || tired || !active || !visible || document.hidden) return;");
    expect(robotSrc).toContain("if (!ready || opts.still || tired || raf || destroyed || !active || !visible || document.hidden) return;");
    expect(robotSrc).toContain("if (late > drawn * 0.6) {");
    expect(fx).toContain('onTired: () => giveUp("robot"),');
    // the scene off its turn rests; only the one on screen plays
    expect(fx).toContain("scenes[cur]?.setActive(false);");
    expect(fx).toContain("s.setActive(true);");
  });

  it("🔴 a background tab or a hero scrolled away clears the turn timers — no timer, no frame, no download", () => {
    expect(fx).toContain("if (!onScreen || document.hidden) return pause();");
    expect(fx).toMatch(/const pause = \(\) => \{[\s\S]*?window\.clearTimeout\(turn\);\s*window\.clearTimeout\(prep\);/);
    // the next scene is prepared only while someone is looking
    expect(fx).toContain("if (onScreen && !document.hidden) void load(otherHero(cur));");
    expect(fx).toContain('document.addEventListener("visibilitychange", onVis);');
  });

  it("🔴 the robot's ground is still CSS: no animation, no filter / blend / will-change (a drift measured ~450 ms per 4 s on the main thread)", () => {
    const bare = robotCss.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(bare.length).toBeGreaterThan(1500);
    expect(bare).not.toMatch(/@keyframes|animation\s*:/);
    expect(bare).not.toMatch(/filter\s*:|backdrop-filter|will-change|mix-blend-mode/);
    expect(fx).not.toContain("is-robo");
    // teeth
    expect(`${bare} .fz-fx__robo > b { animation: drift 16s; }`).toMatch(/animation\s*:/);
  });
});

describe("theme-color is each hero's own top colour", () => {
  it("the wave's night, the robot's lilac (dark: its deep violet)", async () => {
    const { heroTopColour } = await import("./hero-rotation");
    expect(heroTopColour("wave", false)).toBe("#140a38");
    expect(heroTopColour("robot", false)).toBe("#ffffff");
    expect(heroTopColour("robot", true)).toBe("#1d1446");
    // teeth
    expect(heroTopColour("robot", false)).not.toBe(heroTopColour("wave", false));
  });

  it("🔴 Safari's strip: the bar carries the hero's top colour, clipped to its text (invisible), flipped with theme-color", async () => {
    const { paintThemeColour, HERO_BOOT_JS } = await import("./hero-rotation");
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toContain("html:not([data-cover-scrolled]) body:has(.fz-fx) :is(.fz-cover-bar, [data-app-topbar]) {\n  background-color: #140a38;\n  -webkit-background-clip: text;\n  background-clip: text;\n}");
    expect(css).toContain('html[data-hero-top="robot"]:not([data-cover-scrolled]) body:has(.fz-fx) :is(.fz-cover-bar, [data-app-topbar]) {\n  background-color: #ffffff;');
    // the PWA's strip is never given the colour (the hero is under it there)
    expect(css).not.toMatch(/data-hero-top[^{]*\[data-app-topbar-strip\]/);
    // the attribute flips with theme-color — at the middle of the fade, never with data-hero (the start)
    const attrs: Record<string, string> = {};
    paintThemeColour({ querySelectorAll: () => [] as unknown as NodeListOf<HTMLMetaElement>, documentElement: { setAttribute: (n: string, v: string) => void (attrs[n] = v) } }, "robot", false);
    expect(attrs["data-hero-top"]).toBe("robot");
    expect(HERO_BOOT_JS).toContain('d.setAttribute("data-hero-top","robot")');
    expect(fx).toContain('root.removeAttribute("data-hero-top");');
  });
});
