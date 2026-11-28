import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-27 (screenshot of this sheet running past the bottom): "it shouldn't be scrollable, it should fit in
// one page screen unless on a small screen". Measured in Chromium with the live prices: 390×810 and 430×898 do not
// scroll at all; on 375×667 only the feature list scrolls, the Upgrade button stays on screen.
const sheet = readFileSync("features/monetization/upgrade-pro-sheet.tsx", "utf8");

describe("the daily-limit Upgrade to Pro sheet fits one screen", () => {
  it("the sheet itself never scrolls — it is the screen's height, laid out as a column", () => {
    const dialog = /className="fixed inset-0 z-\[150\] overscroll-contain bg-white/;
    expect(dialog.test(sheet)).toBe(true);
    // teeth: the old scrolling sheet does not pass
    expect(dialog.test(sheet.replace('"fixed inset-0 z-[150] overscroll-contain', '"fixed inset-0 z-[150] overflow-y-auto overscroll-contain'))).toBe(false);
    expect(sheet).toContain('<div className="relative mx-auto flex h-full w-full max-w-md flex-col');
  });

  it("only the feature list gives way (and scrolls only when the screen cannot hold it); the button never leaves", () => {
    expect(sheet).toMatch(/<ul data-pro-features="" className="mt-2 min-h-0 flex-1 [^"]*overflow-y-auto/);
    expect(sheet).toContain('<div className="shrink-0 pt-3">\n            <UpgradeButton');
  });

  it("the Pro price with the original crossed out, and the owner's 'Ending soon' wording, nothing cut", () => {
    expect(sheet).toContain("const offer = useProOffer();");
    expect(sheet).toMatch(/\{offer\.off !== null \? <s [^>]*>\{offer\.originalPrice\}<\/s> : null\}/);
    expect(sheet).toContain("Ending soon <span");
    expect(sheet).toContain("{offer.sale.label} · {offer.off}% off");
    expect(sheet).not.toMatch(/truncate[^"]*">\s*\{offer\.sale\.label\}/);
  });
});
