import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { LOADER_BG, LOADER_FEED_WAIT_MS, LOADER_MARK, LOADER_MAX_MS, LOADER_MIN_MS, loaderLeaves, loaderReady } from "./app-loader-rules";

/* Owner 2026-12-18: "set up app loader". */
const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const app = JSON.parse(read("../../app.json")) as { expo: { plugins: unknown[] } };
const splash = app.expo.plugins.find((p) => Array.isArray(p) && p[0] === "expo-splash-screen") as [string, { image: string; imageWidth: number; backgroundColor: string; dark: { backgroundColor: string } }] | undefined;

describe("the app loader", () => {
  it("leaves only once the fonts are in (or failed) and the saved sign-in has been read", () => {
    expect(loaderReady({ loaded: false, error: false }, "signed-in")).toBe(false);
    expect(loaderReady({ loaded: true, error: false }, "loading")).toBe(false);
    expect(loaderReady({ loaded: true, error: false }, "signed-out")).toBe(true);
    expect(loaderReady({ loaded: false, error: true }, "unconfigured")).toBe(true);
  });
  it("never holds the app hostage, and never flickers", () => {
    expect(LOADER_MAX_MS).toBeLessThanOrEqual(6000);
    expect(LOADER_MIN_MS).toBeLessThan(2000); // the lift and the word's assembly, no longer
  });
  it("🔴 the native splash and the loader match, so the hand-over doesn't jump", () => {
    expect(splash).toBeDefined();
    expect(splash![1].imageWidth).toBe(LOADER_MARK);
    expect(splash![1].backgroundColor).toBe(LOADER_BG.light);
    expect(splash![1].dark.backgroundColor).toBe(LOADER_BG.dark);
    expect(read("../components/AppLoader.tsx")).toContain(splash![1].image.replace("./", "../../"));
  });
  it("matches the website's boot splash ground", () => {
    const web = readFileSync(resolve(__dirname, "../../../../features/app-shell/boot-splash.tsx"), "utf8");
    expect(web).toContain("background:#ffffff");
    expect(web).toContain(`background:${LOADER_BG.dark}`);
  });
  it("is on top of the app, fed by the real sign-in state", () => {
    const layout = read("../app/_layout.tsx");
    expect(layout).toMatch(/<AppLoader ready=\{loaderReady\(fonts, auth\.status\)\} \/>/);
    expect(layout).not.toMatch(/if \(!loaded && !error\) return null;/);
  });
  it("holds for the feed's first video, but never past its wait or the failsafe", () => {
    const s = { appReady: true, feedReady: false, feedWaitOver: false, failsafe: false };
    expect(loaderLeaves(s)).toBe(false);
    expect(loaderLeaves({ ...s, feedReady: true })).toBe(true);
    expect(loaderLeaves({ ...s, feedWaitOver: true })).toBe(true);
    expect(loaderLeaves({ ...s, appReady: false, feedReady: true })).toBe(false);
    expect(loaderLeaves({ ...s, appReady: false, failsafe: true })).toBe(true);
    expect(LOADER_FEED_WAIT_MS).toBeLessThan(LOADER_MAX_MS);
    expect(read("../components/AppLoader.tsx")).toMatch(/useFeedReady\(\)/);
  });
  it("the glint stays on the letters: a white copy of the word inside a clipping window", () => {
    const src = read("../components/AppLoader.tsx");
    expect(src).toMatch(/overflow: "hidden"/);
    expect(src).toMatch(/tintColor: theme\.colors\.onGradient/);
  });
});

describe("the loader's F keeps its size", () => {
  /* Owner's screenshot 2026-12-18: the F filled the screen — an Image sized only by absoluteFill was drawn at the
     file's own 768 pt on iOS. Every image of the mark gets an explicit width and height. */
  const unsized = (src: string) => [...src.matchAll(/<Animated\.Image[^>]*>/g)].filter((m) => !/width: (LOADER_MARK|WORDMARK_W), height: (LOADER_MARK|WORDMARK_H)/.test(m[0])).length;
  it("every copy of the mark has an explicit size", () => {
    expect(unsized(read("../components/AppLoader.tsx"))).toBe(0);
  });
  it("the check has teeth", () => {
    expect(unsized('<Animated.Image source={MARK} style={StyleSheet.absoluteFill} />')).toBe(1);
  });
});
