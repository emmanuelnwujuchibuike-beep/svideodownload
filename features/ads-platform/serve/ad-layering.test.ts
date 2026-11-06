import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The full-screen paid ad must cover every viewer a download can finish under (owner, 2026-11-06, screen recording:
 * the wallpaper download's ad played UNDER the wallpaper and was only seen after closing it). Read from the real files,
 * so raising a viewer above the ad, or lowering the ad, fails here.
 */
const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const zOf = (code: string, marker: string): number => {
  const at = code.indexOf(marker);
  if (at < 0) throw new Error(`marker not found: ${marker}`);
  const m = /z-\[(\d+)\]/.exec(code.slice(at, at + 300));
  if (!m) throw new Error(`no z-[n] near: ${marker}`);
  return Number(m[1]);
};

describe("the paid full-screen ad sits above what it follows", () => {
  const ad = zOf(src("features/ads-platform/serve/self-interstitial.tsx"), 'className="fixed inset-0 z-[');
  const under: [string, string, string][] = [
    ["wallpaper viewer", "features/wallpapers/wallpaper-reels.tsx", 'className="fixed inset-0 z-['],
    ["wallpaper gallery", "features/wallpapers/wallpaper-gallery.tsx", 'className="fixed inset-0 z-['],
    ["Ready card on wallpapers", "features/wallpapers/wallpaper-explore.tsx", "<FloatingDownloadProgress layerClass="],
    ["wallpaper reward gate", "features/monetization/wallpaper-reward-gate.tsx", 'z="z-['],
  ];
  for (const [name, file, marker] of under) {
    it(`above the ${name}`, () => {
      expect(ad).toBeGreaterThan(zOf(src(file), marker));
    });
  }
  it("below its own detail sheet, which opens from inside it", () => {
    expect(ad).toBeLessThan(zOf(src("features/ads-platform/serve/ad-detail-sheet.tsx"), 'className="fixed inset-0 z-['));
  });
  it("teeth: the old z-[96] would have failed against the wallpaper viewer", () => {
    expect(96).toBeLessThan(zOf(src("features/wallpapers/wallpaper-reels.tsx"), 'className="fixed inset-0 z-['));
  });
});
