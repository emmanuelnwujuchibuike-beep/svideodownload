import { describe, expect, it } from "vitest";

import { meTabIconUrl } from "./me-tab";

describe("Me tab picture", () => {
  it("no photo or no member keeps the symbol", () => {
    expect(meTabIconUrl("https://x.com", "u1", null)).toBeNull();
    expect(meTabIconUrl("https://x.com", null, "https://a/p.jpg")).toBeNull();
  });
  it("a new photo is a new address (so the cached circle never shows an old face)", () => {
    const a = meTabIconUrl("https://x.com/", "u1", "https://a/p1.jpg");
    const b = meTabIconUrl("https://x.com", "u1", "https://a/p2.jpg");
    expect(a).toMatch(/^https:\/\/x\.com\/api\/v1\/app\/avatar-icon\?u=u1&v=[0-9a-z]+$/);
    expect(a).not.toEqual(b);
    expect(meTabIconUrl("https://x.com", "u1", "https://a/p1.jpg")).toEqual(a);
  });
});

describe("the Me tab photo's size", () => {
  it("is a tab-icon-sized box at 3x, so the 90 px circle never draws 90 pt wide", async () => {
    const { meTabIconSource, ME_TAB_ICON_POINTS, ME_TAB_ICON_SCALE } = await import("./me-tab");
    const src = meTabIconSource("https://x/i.png");
    expect(src).toEqual({ uri: "https://x/i.png", width: 28, height: 28, scale: 3 });
    // teeth: the box at its scale must not exceed the pixels the server sends (90), or it would draw blurry/oversized
    expect(ME_TAB_ICON_POINTS * ME_TAB_ICON_SCALE).toBeLessThanOrEqual(90);
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const layout = readFileSync(resolve(__dirname, "../../app/(tabs)/_layout.tsx"), "utf8");
    expect(layout).toMatch(/src=\{meTabIconSource\(face\)\}/);
    expect(layout).not.toMatch(/src=\{\{ uri: face \}\}/);
  });
});
