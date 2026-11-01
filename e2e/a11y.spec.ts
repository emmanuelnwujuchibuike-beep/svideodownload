import { expect, test } from "@playwright/test";

import { auditMarkup } from "../lib/a11y/audit";

/**
 * Automated accessibility on real pages (2026-10-31) — the `a11y-automation` governance gate.
 *
 * Each key public screen is loaded in a real browser and its rendered DOM is run through the same
 * markup rules the component tests use (lib/a11y/audit.ts): every image has alt text, every button,
 * link and switch has a name, every field a label, nothing focusable hides inside aria-hidden, no
 * duplicate ids, and the document declares its language. Any issue fails with the offending tag.
 */
const SCREENS = ["/", "/login", "/tiktok-video-downloader", "/pricing", "/privacy", "/terms", "/help"];

for (const path of SCREENS) {
  test(`a11y: ${path}`, async ({ page }) => {
    const res = await page.goto(path, { waitUntil: "domcontentloaded" });
    test.skip(!res || res.status() === 404, `${path} is not a page on this build`);
    // the hydrated DOM, not just the server HTML — client components add controls after load
    await page.waitForLoadState("load").catch(() => {});
    const issues = auditMarkup(await page.content(), { document: true });
    expect(issues, issues.map((i) => `${i.rule}: ${i.snippet}`).join("\n")).toEqual([]);
  });
}
