import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { knownRatio, reelFit, REELS_SHAPE_RATIO } from "./reel-fit";

/* Owner 2026-12-18: "only 16x9 vertical should full screen — a square video was stretched from top to bottom". */
describe("how a reel fills the screen", () => {
  it("only 9:16 and taller fills; square, 4:5 and landscape are shown whole", () => {
    expect(reelFit(1080 / 1920)).toBe("cover");
    expect(reelFit(9 / 19.5)).toBe("cover");
    expect(reelFit(1)).toBe("contain");
    expect(reelFit(4 / 5)).toBe("contain");
    expect(reelFit(16 / 9)).toBe("contain");
    expect(reelFit(3 / 4)).toBe("contain");
  });
  it("never crops on a guess", () => expect(reelFit(null)).toBe("contain"));
  it("trusts the stored size, then the poster, then the video track", () => {
    expect(knownRatio({ width: 1080, height: 1080 }, { width: 720, height: 1280 })).toBe(1);
    expect(knownRatio({ width: null, height: null }, { width: 720, height: 1280 }, { width: 1920, height: 1080 })).toBe(0.5625);
    expect(knownRatio(null, undefined, { width: 1920, height: 1080 })).toBeCloseTo(16 / 9);
    expect(knownRatio({ width: 0, height: 10 })).toBeNull();
  });
  it("is the website's own rule", () => {
    const web = readFileSync(resolve(__dirname, "../../../../../lib/media/aspect.ts"), "utf8");
    expect(web).toMatch(/REELS_SHAPE_RATIO = 9 \/ 16;/);
    expect(web).toMatch(/ratio <= REELS_SHAPE_RATIO/);
    expect(REELS_SHAPE_RATIO).toBe(9 / 16);
  });
  it("🔴 the reels screen uses the rule, not a fixed cover", () => {
    const reels = readFileSync(resolve(__dirname, "../../app/reels.tsx"), "utf8");
    expect(reels).not.toMatch(/contentFit="cover"/);
    expect(reels).toMatch(/contentFit=\{fit\}/);
    expect(reels).toMatch(/resizeMode=\{fit\}/);
  });
});
