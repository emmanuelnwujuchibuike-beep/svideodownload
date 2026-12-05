import { describe, expect, it } from "vitest";

import { coverChecker, coverSwitchPoint } from "./use-cover-scrolled";

// Owner, 2026-11-28: "the top header I said shouldn't be gradient on scrolling — I meant when they scrolled passed the
// hero section that has the gradient, not on every scroll down".
describe("the bar turns plain only once the hero's colour has scrolled past it", () => {
  it("with the alive hero: the switch is where its coloured part meets the bar's bottom edge", () => {
    // hero 440 px from the document top (at scrollY 0), bar bottom at 111 px (safe area + 64): 0.8 × 440 − 111 = 241
    expect(coverSwitchPoint({ top: 0, height: 440 }, 111, 0)).toBe(241);
    // measured while already scrolled 100 px: the same document position
    expect(coverSwitchPoint({ top: -100, height: 440 }, 111, 100)).toBe(241);
    // teeth: not the first pixel of scroll any more
    expect(coverSwitchPoint({ top: 0, height: 440 }, 111, 0)).toBeGreaterThan(100);
  });

  it("🔴 the switch is where the PASTE BOX meets the bar — nothing covers the hero while it scrolls (owner, 2026-11-29)", async () => {
    // card 420 px from the document top, bar bottom at 111 px: plain from 309 px of scroll, and not before
    expect(coverSwitchPoint({ top: 0, height: 500 }, 111, 0, 420)).toBe(309);
    // measured while already scrolled 100 px: the same document position
    expect(coverSwitchPoint({ top: -100, height: 500 }, 111, 100, 320)).toBe(309);
    const { readFileSync } = await import("node:fs");
    const hook = readFileSync("features/app-shell/use-cover-scrolled.ts", "utf8");
    expect(hook).toContain('cardTop: () => rect("#download")?.top');
    // no solid "moving" colour over the hero any more
    expect(hook).not.toContain("data-cover-moving");
    expect(readFileSync("app/globals.css", "utf8")).not.toContain("data-cover-moving");
  });

  it("🔴 the bar mounted during the loading screen still follows the hero that arrives after it (owner, 2026-12-05 PWA recording)", () => {
    // the (app) bar mounts on /downloads while loading.tsx is up: no hero, no paste box yet
    // positions are viewport positions, like getBoundingClientRect: they move up as the page scrolls
    let hero: { top: number; height: number } | null = null;
    let card: number | undefined = undefined;
    let y = 0;
    const marks: boolean[] = [];
    const sw = coverChecker(
      { fx: () => (hero ? { top: hero.top - y, height: hero.height } : null), barBottom: () => 111, cardTop: () => (card === undefined ? undefined : card - y), scrollY: () => y },
      (on) => marks.push(on),
    );
    sw.check();
    // the real page arrives: hero 500 px, paste box 420 px down — plain only from 309 px of scroll
    hero = { top: 0, height: 500 };
    card = 420;
    // a little scroll over the video: the bar stays see-through (it used to turn white here — the 4 px kept from mount)
    y = 40;
    sw.check();
    expect(marks).toEqual([]);
    y = 300;
    sw.check();
    expect(marks).toEqual([]);
    // the paste box reaches the bar: now plain, once
    y = 320;
    sw.check();
    sw.check();
    expect(marks).toEqual([true]);
    // back up over the video: see-through again
    y = 100;
    sw.check();
    expect(marks).toEqual([true, false]);
  });

  it("teeth: a switch that kept its loading-screen measurement would have turned the bar white over the video", () => {
    // the pre-fix rule: measured once at mount with no hero = 4 px, kept
    const kept = coverSwitchPoint(null, 111, 0);
    expect(40 > kept).toBe(true);
  });

  it("without the hero (dark mode hides it, other pages have none): plain as soon as the page scrolls", () => {
    expect(coverSwitchPoint(null, 111, 0)).toBe(4);
    expect(coverSwitchPoint({ top: 0, height: 0 }, 111, 0)).toBe(4);
  });
});
