import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The ONE shared liquid glass (app/globals.css, owner 2026-11-01: "convert every normal glass style to iOS 26 liquid
 * glass, and keep it lightweight … the phone must not heat up or drop frames"). Pins the performance rules the brief
 * made hard requirements, each with a fixture that must fail.
 */
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

/** the declarations of one exact selector (first match) */
function rule(src: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`, "m").exec(src)?.[1] ?? "";
}
const blurPx = (decl: string) => Number(/--lg-blur:\s*(\d+)px/.exec(decl)?.[1] ?? NaN);
// from the opening of the block's own comment, so stripping comments removes that one too
const glassBlock = (src: string) => src.slice(src.lastIndexOf("/*", src.indexOf("LIQUID GLASS — the ONE shared glass")), src.lastIndexOf("/*", src.indexOf("FRENZ EXCLUSIVE GLASS")));
const NO_BACKDROP = "@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {\n    .liquid-glass {";
const LESS_TRANSPARENCY = "@media (prefers-contrast: more), (prefers-reduced-transparency: reduce) {\n    .liquid-glass {\n      --lg-fill: 1;";
const LESS_MOTION = "@media (prefers-reduced-motion: reduce) {\n    .liquid-glass-lens {\n      transition: opacity";

function lightweight(src: string): string[] {
  const bad: string[] = [];
  const base = rule(src, ".liquid-glass");
  if (!(blurPx(base) <= 12)) bad.push("base blur over 12px");
  // one backdrop filter: the blur, saturate and a slight lift (2026-11-05 owner: clear glass, not a white pill)
  if (!base.includes("backdrop-filter: blur(var(--lg-blur)) saturate(180%) brightness(1.03);")) bad.push("base filter");
  // 2026-11-04 owner (iOS 27 edges, ConvertEasy's tab bar as the reference): a 1 px white crystal border and ONE 0.5 px
  // grey hairline ring outside it
  // 2026-11-05: the border stays clear — the rim is the shared ::before glint ring (bright top-left and bottom-right)
  if (!base.includes("border: 1px solid var(--lg-edge);") || !base.includes("--lg-edge: transparent;") || !src.includes(":is(.frenz-nav-glass, .liquid-glass)::before {")) bad.push("crystal edge");
  if (!base.includes("0 0 0 0.5px var(--lg-line),") || !base.includes("--lg-line: rgb(16 16 20 / 0.1);")) bad.push("hairline edge");
  // 2026-11-04 owner (iOS 27.2): the white reflection runs along the TOP and BOTTOM only, fading before the ends —
  // one static ::after on every glass family; a full-wrap inset line would light the sides too
  const spec = rule(src, ":is(.liquid-glass, .frenz-nav-glass, .glass, .glass-strong, .ex-glass)::after");
  if (!/inset 0 2px 0 -0\.5px var\(--lg-hi/.test(spec)) bad.push("top reflection");
  if (!/inset 0 -1\.5px 0 -0\.25px var\(--lg-hi/.test(spec)) bad.push("bottom reflection");
  if (!/(?:^|\s)mask-image: linear-gradient\(90deg, transparent 4%, black 30%, black 70%, transparent 96%\)/.test(spec)) bad.push("reflection reaches the sides");
  if (/inset 0 1\.5px 0\.5px/.test(base)) bad.push("full-wrap specular line");
  if (!(blurPx(rule(src, ".liquid-glass-sheet")) <= 12)) bad.push(".liquid-glass-sheet blur over 12px");
  // in-flow cards, glass-on-glass and the reel capsule never blur
  if (!src.includes(".liquid-glass-card,\n  .liquid-glass--flat,\n  .liquid-glass--dark {\n    -webkit-backdrop-filter: none;\n    backdrop-filter: none;")) bad.push("card/flat/dark keep a blur");
  // the lens moves on transform (and fades) only, on the brief's spring, and is the one will-change
  const lens = rule(src, ".liquid-glass-lens");
  // the app's spring press, unchanged (owner, 2026-11-01: "don't change the spring press")
  if (!lens.includes("transition: transform 0.5s cubic-bezier(0.28, 1.4, 0.46, 1), opacity 0.2s ease;")) bad.push("lens transition");
  if (!lens.includes("will-change: transform")) bad.push("lens will-change");
  const block = glassBlock(src);
  const code = block.replace(/\/\*[\s\S]*?\*\//g, "");
  if ((code.match(/will-change/g) ?? []).length !== 1) bad.push("will-change outside the lens");
  if (/transition:[^;]*(backdrop-filter|box-shadow|background|width|filter)/.test(code)) bad.push("animates a costly property");
  if (/feDisplacementMap|<canvas|webgl|animation:[^;]*blur/i.test(code)) bad.push("refraction / animated blur");
  if (!block.includes(NO_BACKDROP)) bad.push("no-backdrop fallback");
  if (!block.includes(LESS_TRANSPARENCY)) bad.push("reduced-transparency fallback");
  if (!block.includes(LESS_MOTION)) bad.push("reduced-motion");
  return bad;
}

describe("the shared liquid glass is lightweight", () => {
  it("meets every performance rule of the brief", () => {
    expect(lightweight(css)).toEqual([]);
  });
  it("teeth: a heavier blur, a blurred card, a second will-change, an animated shadow, a missing fallback each fail", () => {
    expect(lightweight(css.replace("--lg-blur: 4px;", "--lg-blur: 24px;"))).toContain("base blur over 12px"); // base is 4 px since 2026-11-03
    expect(lightweight(css.replace(".liquid-glass-card,\n  .liquid-glass--flat,\n  .liquid-glass--dark {", ".liquid-glass-x {"))).toContain("card/flat/dark keep a blur");
    expect(lightweight(css.replace(".liquid-glass-pill {\n    --lg-drop", ".liquid-glass-pill {\n    will-change: transform;\n    --lg-drop"))).toContain("will-change outside the lens");
    expect(lightweight(css.replace("opacity 0.2s ease;\n  }\n  /* 2026-11-03 (owner, the reference's press)", "box-shadow 0.2s ease;\n  }\n  /* 2026-11-03 (owner, the reference's press)"))).toEqual(expect.arrayContaining(["lens transition", "animates a costly property"]));
    expect(lightweight(css.replace("inset 0 2px 0 -0.5px var(--lg-hi", "inset 0 0 0 -0.5px var(--lg-hi"))).toContain("top reflection");
    expect(lightweight(css.replace("inset 0 -1.5px 0 -0.25px var(--lg-hi", "inset 0 0 0 0 var(--lg-hi"))).toContain("bottom reflection");
    expect(lightweight(css.replace("    mask-image: linear-gradient(90deg, transparent 4%, black 30%", "    mask-image: linear-gradient(90deg, black 4%, black 30%"))).toContain("reflection reaches the sides");
    expect(lightweight(css.replace("      0 0 0 0.5px var(--lg-line),\n", "      0 0 0 0.5px var(--lg-line),\n      inset 0 1.5px 0.5px var(--lg-hi),\n"))).toContain("full-wrap specular line");
    expect(lightweight(css.replace(LESS_TRANSPARENCY, "@media (prefers-contrast: more) {\n    .liquid-glass {\n      --lg-fill: 1;"))).toContain("reduced-transparency fallback");
  });
  // 2026-11-04 (owner): the iOS 27 edges — white crystal, and the grey hairline ink rgb(16 16 20) outside it
  it("adds no colour beyond white, the neutral dark surfaces, the grey hairline and the existing shadow ink", () => {
    const code = glassBlock(css).replace(/\/\*[\s\S]*?\*\//g, "");
    const colours = new Set((code.match(/rgb\(\d+ \d+ \d+|--lg-rgb: \d+ \d+ \d+/g) ?? []).map((c) => c.replace(/^--lg-rgb: /, "rgb(")));
    expect([...colours].sort()).toEqual(["rgb(0 0 0", "rgb(14 14 20", "rgb(16 16 20", "rgb(18 18 22", "rgb(255 255 255", "rgb(28 28 34"]);
  });
});
