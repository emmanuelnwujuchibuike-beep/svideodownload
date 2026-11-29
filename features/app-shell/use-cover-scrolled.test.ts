import { describe, expect, it } from "vitest";

import { coverSwitchPoint } from "./use-cover-scrolled";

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

  it("in between (moved, still over the hero) the bar is the hero's own colour, solid — text never shows through it", async () => {
    const { readFileSync } = await import("node:fs");
    const hook = readFileSync("features/app-shell/use-cover-scrolled.ts", "utf8");
    expect(hook).toContain("const mid = !now && y > 4;");
    expect(hook).toContain('root.removeAttribute("data-cover-moving");');
    expect(readFileSync("app/globals.css", "utf8")).toMatch(
      /html\[data-cover-moving\]:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) :is\(\.fz-cover-bar, \[data-app-topbar\], \[data-app-topbar-strip\]\) \{\s*background-color: #150b3d;/,
    );
    // the robot's turn: its own lilac
    expect(readFileSync("app/globals.css", "utf8")).toMatch(
      /html\[data-hero="robot"\]\[data-cover-moving\]:not\(\[data-cover-scrolled\]\) body:has\(\.fz-fx\) :is\(\.fz-cover-bar, \[data-app-topbar\], \[data-app-topbar-strip\]\) \{\s*background-color: #efebfd;/,
    );
  });

  it("without the hero (dark mode hides it, other pages have none): plain as soon as the page scrolls", () => {
    expect(coverSwitchPoint(null, 111, 0)).toBe(4);
    expect(coverSwitchPoint({ top: 0, height: 0 }, 111, 0)).toBe(4);
  });
});
