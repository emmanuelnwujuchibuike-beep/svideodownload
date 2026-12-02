import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { planCanDownloadProWallpaper, WALLPAPER_PRO_ONLY_MESSAGE, wallpaperIsProOnly } from "./wallpapers-limits";

const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("4K wallpapers download on Pro and above only; below 4K is free (owner, 2026-10-31)", () => {
  it("4K — portrait or landscape — is Pro; below 4K and unmeasured are free", () => {
    expect(wallpaperIsProOnly(2160, 3840)).toBe(true);
    expect(wallpaperIsProOnly(3840, 2160)).toBe(true);
    expect(wallpaperIsProOnly(1440, 2560)).toBe(false);
    expect(wallpaperIsProOnly(1080, 1920)).toBe(false);
    expect(wallpaperIsProOnly(null, null)).toBe(false);
  });

  it("the offer says 4K is not free and to upgrade to Pro for it", () => {
    // 2026-12-02 (0336): a wallpaper is Pro by size OR by the admin's choice — the words say both
    expect(WALLPAPER_PRO_ONLY_MESSAGE).toMatch(/This wallpaper is not free/);
    expect(WALLPAPER_PRO_ONLY_MESSAGE).toMatch(/Upgrade to Pro for Pro wallpapers, every 4K one included/);
    expect(code("features/wallpapers/wallpaper-reels.tsx")).toContain("{fourK ? WALLPAPER_PRO_ONLY_MESSAGE");
  });

  it("Pro and Business may download them; Free may not", () => {
    expect(planCanDownloadProWallpaper("pro")).toBe(true);
    expect(planCanDownloadProWallpaper("business")).toBe(true);
    expect(planCanDownloadProWallpaper("free")).toBe(false);
  });

  it("the server refuses BEFORE spending the allowance, and never edge-caches a Pro download", () => {
    const route = code("app/api/wallpaper/route.ts");
    const gate = route.indexOf("proOnly && !planCanDownloadProWallpaper(plan)");
    const spend = route.indexOf("await consumeDaily(");
    expect(gate).toBeGreaterThan(-1);
    expect(spend).toBeGreaterThan(gate);
    expect(route).toContain('code: "PRO_REQUIRED"');
    expect(route).toContain('isDownload && proOnly ? "private, no-store" : IMMUTABLE');
    // the row is resolved before the gate, so the gate knows it is Pro-only
    expect(route.indexOf("proOnly = found.proOnly")).toBeLessThan(route.indexOf("enforceWallpaperAllowance(request, downloadId, id, proOnly)"));
  });

  it("the row mapping and the image lookup both carry the flag", () => {
    const server = code("lib/wallpapers-server.ts");
    // 0336: the admin's choice rides with the size, in the list and in the download gate's lookup
    expect(server).toContain("proOnly: wallpaperIsProOnly(row.width, row.height, row.access),");
    expect(server).toContain('let res = await read("title, image_url, width, height, access");');
    expect(server).toContain("proOnly: wallpaperIsProOnly(data.width, data.height, data.access),");
  });

  it("0336: the admin's Free / Pro choice beats the 4K rule; auto (and every row before 0336) keeps it (teeth)", () => {
    expect(wallpaperIsProOnly(1080, 1920, "pro")).toBe(true);
    expect(wallpaperIsProOnly(2160, 3840, "free")).toBe(false);
    expect(wallpaperIsProOnly(2160, 3840, "auto")).toBe(true);
    expect(wallpaperIsProOnly(1080, 1920, "auto")).toBe(false);
    expect(wallpaperIsProOnly(2160, 3840, null)).toBe(true);
    expect(wallpaperIsProOnly(null, null, "pro")).toBe(true);
    // the bulk route and the page's tools
    const route = code("app/api/admin/wallpapers/route.ts");
    expect(route).toContain('.update({ access: body.access }).in("id", ids)');
    expect(code("app/api/admin/wallpapers/upload/route.ts")).toContain("commitWallpaperUpload(owner, body.key, { title, category, access })");
    const page = code("features/wallpapers/wallpaper-explore.tsx");
    expect(page).toContain('body: JSON.stringify({ ids: [...selected], access })');
    expect(page).toContain('uploadWallpapersDirect("/api/admin/wallpapers/upload", files, { access: uploadAccess.current })');
    // a member's share never takes an access choice
    expect(code("lib/wallpapers-upload.ts")).toContain('const access = owner.kind === "admin" && row.access && row.access !== "auto" ? row.access : null;');
  });

  it("a Free member in the reels viewer goes to the offer, never through a reward ad first", () => {
    const reels = code("features/wallpapers/wallpaper-reels.tsx");
    expect(reels).toContain("planReady && !isPremium ? setUpgrade4k(true) : onDownload(current)");
  });

  it("teeth: a gate that treats every plan alike, or reads only the width, fails", () => {
    const leaky = (_plan: "free" | "pro" | "business") => true;
    expect(leaky("free")).not.toBe(planCanDownloadProWallpaper("free"));
    const widthOnly = (w: number, _h: number) => w >= 3840;
    expect(widthOnly(2160, 3840)).not.toBe(wallpaperIsProOnly(2160, 3840));
  });
});
