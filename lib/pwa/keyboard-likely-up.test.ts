import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { keyboardLikelyUp } from "./use-visual-viewport";

// iPhone 15 Pro Max-class screen in CSS px (iOS reports the portrait size in any orientation)
const W = 430;
const H = 932;

describe("keyboard check on return to the app (owner 2026-11-02: chat header under the clock)", () => {
  it("installed app, no keyboard: the whole screen is visible", () => {
    expect(keyboardLikelyUp(932, W, H, true)).toBe(false);
  });

  it("Safari with its bars, no keyboard, is still not a keyboard", () => {
    expect(keyboardLikelyUp(780, W, H, true)).toBe(false);
  });

  it("a real keyboard is", () => {
    expect(keyboardLikelyUp(560, W, H, true)).toBe(true);
  });

  it("landscape judges against the short side", () => {
    expect(keyboardLikelyUp(410, W, H, false)).toBe(false);
    expect(keyboardLikelyUp(200, W, H, false)).toBe(true);
  });

  it("no screen size → never claims a keyboard (the reset still runs)", () => {
    expect(keyboardLikelyUp(500, 0, 0, true)).toBe(false);
  });

  it("the thread resets on return even with the composer focused — not only via settle()", () => {
    const s = readFileSync("lib/pwa/use-visual-viewport.ts", "utf8");
    expect(s).toContain('document.addEventListener("visibilitychange", onResume)');
    expect(s).toMatch(/if \(isEditing\(\) && ae instanceof HTMLElement\) ae\.blur\(\);/);
  });
});
