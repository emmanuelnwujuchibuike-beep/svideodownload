import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A member's landing is /downloads, rendered on every entry, and the guest landing's hero is the same top section.
 * Owner, 2026-11-01: "the plan is to reduce the landing and Download weight" — the Wallpapers card is static and Frenz
 * AI is a plain glass row, so neither page reads the wallpaper library or the Frenz AI promotion any more (the
 * library streamed in since 2026-10-09; the promotion was a cached read plus a media driver on the client).
 */
const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const ENTRY_FILES = [
  "app/(app)/downloads/page.tsx",
  "components/landing/hero.tsx",
  "features/downloads/downloads-page.tsx",
  "features/downloads/download-page-core.tsx",
  "features/downloads/home-screen.tsx",
  "features/downloads/tool-rows.tsx",
];

/** every read or client driver that the static cards replaced */
function heavyReads(src: string): string[] {
  const hits: string[] = [];
  if (/\blistWallpapers\b/.test(src)) hits.push("listWallpapers");
  if (/\bgetAiPromo\b/.test(src)) hits.push("getAiPromo");
  if (/\bAiPromoLoader\b|ai-promo-driver/.test(src)) hits.push("promo media");
  if (/\bRotatingWallpaperLayers\b|wallpaper-cta-rotator/.test(src)) hits.push("wallpaper rotator");
  return hits;
}

describe("the landing and /downloads read no wallpapers and no AI promotion", () => {
  it("no entry file reads or drives them", () => {
    const offenders = ENTRY_FILES.map((f) => ({ f, hits: heavyReads(code(f)) })).filter((x) => x.hits.length);
    expect(offenders).toEqual([]);
  });
  it("teeth: each way back in is caught", () => {
    expect(heavyReads("const wallpapers = listWallpapers(null, 10);")).toEqual(["listWallpapers"]);
    expect(heavyReads("const [a, aiPromo] = await Promise.all([x(), getAiPromo()]);")).toEqual(["getAiPromo"]);
    expect(heavyReads("{playsPromo ? <AiPromoLoader promo={aiPromo!} /> : null}")).toEqual(["promo media"]);
    expect(heavyReads('<RotatingWallpaperLayers urls={rotateUrls} sizes="50vw" />')).toEqual(["wallpaper rotator"]);
  });
  it("the Frenz AI and Wallpapers rows sit between the paste card and Batch download on both pages", () => {
    for (const f of ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx"]) {
      const s = code(f);
      const card = s.indexOf('id="download"');
      const rows = s.indexOf("<ToolRows");
      const batch = s.indexOf("<MultiLinkButton");
      expect(card, f).toBeGreaterThan(-1);
      expect(rows, f).toBeGreaterThan(card);
      expect(batch, f).toBeGreaterThan(rows);
      // the old showcase tiles are gone, not kept further down as well
      expect(s, f).not.toContain("HomeTools");
    }
  });
  it("the rows are static paint, warmed after load: no fetch, no timer, nothing that turns", () => {
    const row = code("features/downloads/tool-rows.tsx");
    // 2026-12-01: cubes like the Aurum dashboard (globals.css .fz-cube) — light glass, static: no blur, no glow, no animation
    expect(row).toContain("CubeFace");
    expect(row).toContain("CUBE_CELL");
    expect(row).not.toMatch(/backdrop-blur|animate-/);
    const css = code("app/globals.css");
    const cube = css.slice(css.indexOf("  .fz-cube {"), css.indexOf("  .dark .fz-cube-label"));
    expect(cube.length).toBeGreaterThan(200);
    expect(cube).not.toMatch(/backdrop-filter|animation|@keyframes/);
    expect(row).toContain("spinner={false}");
    // warmed once the page has LOADED (TapOnceLink's warmOnIdle → afterPageLoad), never by a viewport prefetch
    expect(row).toContain("warmOnIdle");
    expect(row).toContain("prefetch={false}");
    for (const t of ["ai_clicked", "wallpapers_clicked"]) expect(row).toContain(`track="${t}"`);
    expect(row).not.toMatch(/fetch\(|setInterval|setTimeout|animate-|useEffect|"use client"|<Image\b|<img\b/);
  });
});
