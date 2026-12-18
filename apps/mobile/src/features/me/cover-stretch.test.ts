import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { stretchAt } from "./cover-stretch";

/* Owner 2026-12-18: "Profile page is dragging down with the cover picture." */
describe("the profile cover on a pull-down", () => {
  it("stays pinned to the top of the screen and meets the content exactly", () => {
    const H = 230;
    for (const d of [0, 40, 120, 300]) {
      const { translateY, scale } = stretchAt(d, H);
      // the content moved down by d; the cover's box is [d, d + H] before its transform (scale about its centre)
      const centre = d + H / 2 + translateY;
      expect(centre - (H * scale) / 2).toBeCloseTo(0); // top edge at the screen's top
      expect(centre + (H * scale) / 2).toBeCloseTo(d + H); // bottom edge where the content starts
    }
  });
  it("does nothing while scrolling up", () => expect(stretchAt(-80, 200)).toEqual({ translateY: -0, scale: 1 }));
  it("🔴 the profile wires the page's scroll into the cover", () => {
    const src = readFileSync(resolve(__dirname, "../../app/(tabs)/profile.tsx"), "utf8");
    expect(src.match(/scrollY=\{scrollY\}/g)?.length).toBe(2);
    expect(src).toMatch(/transform: scrollY \? coverStretch\(scrollY, height\)/);
    expect(readFileSync(resolve(__dirname, "./cover-stretch.ts"), "utf8")).toMatch(/outputRange: \[-height \/ 2, 0\][\s\S]*outputRange: \[2, 1\]/);
  });
});
