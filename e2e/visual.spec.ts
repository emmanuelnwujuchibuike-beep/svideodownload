import { expect, test } from "@playwright/test";

/**
 * Visual regression (2026-10-31) — the `visual-regression` governance gate.
 *
 * Critical screens are compared pixel-for-pixel against approved snapshots kept next to this file
 * (e2e/visual.spec.ts-snapshots/). A change that moves, recolours or drops something on these screens
 * fails until a person looks at the diff and approves it:
 *
 *   npm run test:visual                    compare against the approved snapshots
 *   npm run test:visual -- --update-snapshots   approve the current look (commit the PNGs)
 *
 * Only screens that do not change by themselves are here (no feeds, no rotating wallpapers, no live
 * counts), animations are frozen and the caret hidden, so a failure is a real visual change.
 * The first run on a machine with no snapshots records them and reports that it did.
 */
const SCREENS: { name: string; path: string }[] = [
  { name: "login", path: "/login" },
  { name: "privacy", path: "/privacy" },
  { name: "terms", path: "/terms" },
];

test.use({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, colorScheme: "light" });

for (const s of SCREENS) {
  test(`visual: ${s.name}`, async ({ page }) => {
    await page.goto(s.path, { waitUntil: "load" });
    await page.addStyleTag({ content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${s.name}.png`, { fullPage: false, maxDiffPixelRatio: 0.01 });
  });
}
