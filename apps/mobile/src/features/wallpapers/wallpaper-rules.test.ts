import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { AppWallpaper } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { ALL, allowanceLine, categoryChips, filterWallpapers, loadFailure, saveRefusal, sizeLabel, tileRatio, wallpaperFileName } from "./wallpaper-rules";

const app = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const web = (p: string) => readFileSync(resolve(__dirname, "../../../../..", p), "utf8");

const wp = (o: Partial<AppWallpaper>): AppWallpaper => ({ id: "w", name: "Dusk", category: "Nature", thumbUrl: "t", imageUrl: "i", width: 1170, height: 2532, credit: "@ada", downloads: 3, proOnly: false, ...o });

/** Words that would sell, or send someone to buy, on the iPhone (App Store 3.1.1). */
function sellingWords(src: string): string[] {
  return ["Upgrade", "Go Pro", "go Pro", "Subscribe", "Buy", "price", "Coming soon"].filter((w) => src.includes(w));
}

describe("wallpapers in the app", () => {
  it("filters by category and search", () => {
    const list = [wp({ id: "a" }), wp({ id: "b", name: "City lights", category: "Urban", credit: "Urban" })];
    expect(categoryChips(["Nature", "Urban"])).toEqual([ALL, "Nature", "Urban"]);
    expect(filterWallpapers(list, "Urban", "").map((w) => w.id)).toEqual(["b"]);
    expect(filterWallpapers(list, ALL, "ada").map((w) => w.id)).toEqual(["a"]);
    expect(filterWallpapers(list, ALL, "  ").length).toBe(2);
  });

  it("shows a real size or none, and keeps tiles even", () => {
    expect(sizeLabel(wp({}))).toBe("1170 × 2532");
    expect(sizeLabel(wp({ width: null }))).toBeNull();
    expect(tileRatio(wp({ width: 4000, height: 1000 }))).toBe(1);
    expect(tileRatio(wp({ width: null }))).toBe(9 / 16);
  });

  it("says the allowance and refusals in the server's own words", () => {
    expect(allowanceLine(5)).toBe("Save up to 5 wallpapers a day, free.");
    expect(allowanceLine(0)).toBeNull();
    expect(saveRefusal(429, { error: "That's your 5 free wallpapers for today." })).toBe("That's your 5 free wallpapers for today.");
    expect(saveRefusal(404, null)).toMatch(/isn't available/);
    expect(wallpaperFileName("ab-12", "image/png")).toBe("frenz-wallpaper-ab-12.png");
  });

  it("is a real screen now, with nothing that sells", () => {
    const screen = app("app/wallpapers.tsx");
    const rules = app("features/wallpapers/wallpaper-rules.ts");
    expect(sellingWords(screen + rules)).toEqual([]);
    expect(screen).toMatch(/getApi\(\)\s*\.wallpapers\(/);
    expect(screen).toMatch(/api\.wallpaperFileUrl\(w\.id, saveId, reward\)/);
    expect(screen).toMatch(/Authorization: `Bearer \$\{token\}`/);
    expect(screen).toMatch(/"X-Client": client/);
  });

  it("catches selling words (teeth)", () => {
    expect(sellingWords("<Badge label=\"Coming soon\" /> Upgrade to Pro")).toEqual(["Upgrade", "Coming soon"]);
  });

  it("the server keeps Pro-only wallpapers and upgrade pitches away from the iPhone", () => {
    expect(web("app/api/v1/app/wallpapers/route.ts")).toMatch(/all\.filter\(\(w\) => !\(ios && w\.proOnly\)\)/);
    const door = web("app/api/wallpaper/route.ts");
    expect(door).toMatch(/error: ios \? "This wallpaper can't be saved here\." : WALLPAPER_PRO_ONLY_MESSAGE/);
    expect(door).toMatch(/error: ios \? `That's your \$\{limit\} free wallpapers for today\. The count resets at midnight UTC\.` : wallpaperLimitMessage\(limit\)/);
    expect(door).toMatch(/userId = \(await getSessionUser\(request\)\)\?\.id \?\? null;/);
  });
});

describe("loadFailure", () => {
  it("names a timeout apart from a dropped connection and a server fault", () => {
    const t = loadFailure({ code: "timeout" });
    const n = loadFailure({ code: "network" });
    const s = loadFailure({ code: "upstream_error" });
    expect(new Set([t, n, s]).size).toBe(3);
    expect(t).toMatch(/too long/);
    expect(loadFailure(new Error("x"))).toBe("Wallpapers couldn't load. Try again.");
  });
});
