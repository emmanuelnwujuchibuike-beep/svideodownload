import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DEFAULT_LANDING } from "@/lib/landing/settings";

const src = (p: string) => readFileSync(p, "utf8");

describe("service warning above the paste box (owner 2026-11-02, Supabase outage)", () => {
  // owner, 2026-11-04: "remove that warning text from the landing pages" — OFF by default and when unset; only an
  // explicit admin "on" shows it
  it("is OFF by default and when the stored row doesn't say true", () => {
    expect(DEFAULT_LANDING.serviceNoticeEnabled).toBe(false);
    expect(src("lib/landing/settings.ts")).toContain("serviceNoticeEnabled: raw.serviceNoticeEnabled === true");
  });

  it("an admin can turn it off: the route accepts it and the save keeps it", () => {
    expect(src("app/api/admin/landing/route.ts")).toContain("serviceNoticeEnabled: z.boolean().optional()");
    expect(src("lib/landing/settings.ts")).toContain('serviceNoticeEnabled: pick("serviceNoticeEnabled") === true');
    expect(src("features/admin/landing-editor.tsx")).toContain("JSON.stringify({ serviceNoticeEnabled: next })");
  });

  it("sits above the paste box on the landing, /downloads and every downloader page", () => {
    expect(src("components/landing/hero.tsx")).toContain("notice={landing.serviceNoticeEnabled ? <ServiceNotice /> : null}");
    expect(src("app/(app)/downloads/page.tsx")).toContain("notice={landing.serviceNoticeEnabled ? <ServiceNotice /> : null}");
    // the downloader pages live on download.frenzsave.com since 2026-12-05
    for (const dl of [src("app/(download)/download-site/[downloader]/page.tsx"), src("app/(download)/download-site/page.tsx")]) {
      expect(dl.indexOf("<ServiceNotice")).toBeGreaterThan(-1);
      expect(dl.indexOf("<ServiceNotice")).toBeLessThan(dl.indexOf("<DownloadBox"));
    }
    for (const p of ["features/downloads/download-page-core.tsx", "features/downloads/downloads-page.tsx"]) {
      const s = src(p);
      expect(s.indexOf("{notice ?")).toBeLessThan(s.indexOf("<DownloadBox"));
    }
  });

  it("has a warning icon, plain HTML — no script, no animation", () => {
    const s = src("features/downloads/service-notice.tsx");
    expect(s).toContain("TriangleAlert");
    expect(s).not.toContain('"use client"');
    expect(s).not.toMatch(/animate-/);
  });
});
