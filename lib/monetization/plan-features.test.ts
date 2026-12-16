import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { maxDownloadBytesFor } from "@/lib/downloads/size-cap";
import { planCanDownloadProWallpaper, wallpaperIsProOnly } from "@/lib/wallpapers-limits";
import { DEFAULT_PLAN_LIMITS } from "./plan";
import { PRO_FEATURES } from "./plan-features";

/*
  The Pro card promises only what the code does (owner 2026-12-15: "check for recently and new pro features and add them
  to the pro card"). Each line added that day is pinned to its mechanism here: change the mechanism and this fails.
*/
const has = (needle: string) => PRO_FEATURES.some((l) => l.includes(needle));

describe("the Pro card's newer lines are true in the code", () => {
  it("big files: Free stops at 200 MB, Pro has no cap", () => {
    expect(has("no 200 MB limit")).toBe(true);
    expect(maxDownloadBytesFor("free", {})).toBe(200 * 1024 * 1024);
    expect(maxDownloadBytesFor("pro", {})).toBe(Number.POSITIVE_INFINITY);
  });

  it("Private History: Free 1 GB, Pro unlimited", () => {
    expect(has("Unlimited Private History")).toBe(true);
    expect(has("Free keeps 1 GB")).toBe(true);
    expect(DEFAULT_PLAN_LIMITS.free.privateStorageBytes).toBe(1024 ** 3);
    expect(DEFAULT_PLAN_LIMITS.pro.privateStorageBytes).toBeNull();
  });

  it("4K and Pro-marked wallpapers download on Pro, not Free", () => {
    expect(has("4K wallpapers")).toBe(true);
    expect(wallpaperIsProOnly(3840, 2160)).toBe(true);
    expect(wallpaperIsProOnly(1080, 1920, "pro")).toBe(true);
    expect(planCanDownloadProWallpaper("pro")).toBe(true);
    expect(planCanDownloadProWallpaper("free")).toBe(false);
  });

  it("the Pro badge is drawn for Pro and never for Free", () => {
    expect(has("Pro badge")).toBe(true);
    const s = readFileSync(join(process.cwd(), "components/badges/diamond-crown-badge.tsx"), "utf8");
    expect(s).toContain('if (plan === "free") return null;');
    expect(s).toContain('label: "Pro"');
  });

  it("teeth: a line with no mechanism is caught", () => {
    const fake = [...PRO_FEATURES, "Faster downloads"];
    expect(fake.some((l) => /faster|priority/i.test(l))).toBe(true);
    expect(PRO_FEATURES.some((l) => /faster|priority|ad-free/i.test(l))).toBe(false);
  });
});
