import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ASSEMBLE_MS, wordmarkTiles, WORDMARK_H, WORDMARK_W } from "./wordmark-tiles";

/* Owner 2026-12-18: "the loader is very poor … even the website PWA is better with its animation. I told you more
   premium than the PWA". The app builds the FrenzSave word exactly as the PWA does — checked here against the
   website's own generated code, run as-is — then adds the F's lift, the glint and the swell. */
const web = readFileSync(resolve(__dirname, "../../../../lib/brand/wordmark-assemble.ts"), "utf8");
const webSize = readFileSync(resolve(__dirname, "../../../../lib/brand/wordmark.ts"), "utf8");

/** Run the website's tile builder and read each tile's numbers back out of its HTML. */
function websiteTiles() {
  const js = JSON.parse(web.match(/ASSEMBLE_BUILD_JS = (".*");/)![1]!) as string;
  const html = (new Function(`return (${js})()`) as () => string)();
  return [...html.matchAll(/--x:([-\d.]+)px;--y:([-\d.]+)px;--w:([-\d.]+)px;--h:([-\d.]+)px;--dx:([-\d]+)px;--dy:([-\d]+)px;--r:([-\d]+)deg;--d:(\d+)ms/g)].map((m) => {
    const [x, y, w, h, dx, dy, r, d] = m.slice(1).map(Number);
    return { x, y, w, h, dx, dy, r, d };
  });
}

describe("the FrenzSave word assembles like the website's", () => {
  it("tile for tile: the same cuts, the same flights, the same order", () => {
    const theirs = websiteTiles();
    expect(theirs.length).toBe(Number(web.match(/ASSEMBLE_CELLS = (\d+)/)![1]));
    expect(wordmarkTiles()).toEqual(theirs);
  });
  it("the same word, size and timing", () => {
    expect(webSize).toContain(`WORDMARK_W = ${WORDMARK_W};`);
    expect(webSize).toContain(`WORDMARK_H = ${WORDMARK_H};`);
    expect(web).toContain(`ASSEMBLE_MS = ${ASSEMBLE_MS};`);
    const ours = readFileSync(resolve(__dirname, "../../assets/wordmark.png"));
    const theirs = readFileSync(resolve(__dirname, "../../../../public/brand/wordmark.png"));
    expect(ours.equals(theirs)).toBe(true);
  });
  it("the check has teeth: a different seed builds a different word", () => {
    const tiles = wordmarkTiles();
    const shifted = tiles.map((t) => ({ ...t, d: t.d + 1 }));
    expect(shifted).not.toEqual(websiteTiles());
  });
  it("the loader uses it: F lift, tiles, then the clean picture with the glint", () => {
    const src = readFileSync(resolve(__dirname, "../components/AppLoader.tsx"), "utf8");
    expect(src).toMatch(/wordmarkTiles/);
    expect(src).toMatch(/Animated\.spring\(lift/);
    expect(src).toMatch(/built \?/);
    expect(src).toMatch(/isReduceMotionEnabled/);
  });
});
