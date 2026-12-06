import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { analyticsPath } from "@/lib/ads-site/host";
import { pageOnSite, siteOfPath } from "@/lib/analytics/site-of-path";

import { categoryOf, SITE_ENQUIRY_KIND, SITE_VISIT_KIND } from "./activity-categories";
import { compareSites } from "./site-comparison";

/*
  Owner, 2026-12-05: "activities from download.frenzsave.com and ad.frenzsave.com should be reported on admin dashboard
  like live activities. downloads should be differentiated in admin with label of where it come from, and comparison of
  both pages should be calculated last 1hr, 6hrs, 12hrs and 24hrs".
*/

const NOW = Date.parse("2026-12-05T12:00:00Z");
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

describe("where a visit or a download came from", () => {
  it("download.frenzsave.com records under its own folder, and the path names the site", () => {
    expect(analyticsPath("download.frenzsave.com", "/")).toBe("/download-site");
    expect(analyticsPath("download.frenzsave.com", "/tiktok-video-downloader")).toBe("/download-site/tiktok-video-downloader");
    expect(analyticsPath("frenzsave.com", "/downloads")).toBe("/downloads");
    expect(siteOfPath("/download-site/tiktok-video-downloader")).toBe("download");
    expect(siteOfPath("/ads-site/pricing")).toBe("ad");
    expect(siteOfPath("/downloads")).toBe("main");
    expect(pageOnSite("/download-site/tiktok-video-downloader")).toBe("/tiktok-video-downloader");
    // teeth: a look-alike folder is not the download site, and no path is no guess
    expect(siteOfPath("/download-sitemap")).toBe("main");
    expect(siteOfPath(null)).toBeNull();
  });

  it("the subdomain rows have their own Sites tab, never Ads", () => {
    expect(categoryOf(SITE_VISIT_KIND)).toBe("sites");
    expect(categoryOf(SITE_ENQUIRY_KIND)).toBe("sites");
  });

  it("the feed labels every download it can, and shows the label", () => {
    expect(readFileSync("lib/admin/activity.ts", "utf8")).toContain("await labelDownloadSites(db, downloadItems);");
    expect(readFileSync("features/admin/activity-feed.tsx", "utf8")).toContain("{item.site}");
  });
});

describe("frenzsave.com vs download.frenzsave.com, 1h / 6h / 12h / 24h", () => {
  const rows = [
    { event_type: "download_completed", path: "/download-site/tiktok-video-downloader", visitor_id: "a", occurred_at: ago(0.5) },
    { event_type: "download_completed", path: "/downloads", visitor_id: "b", occurred_at: ago(0.5) },
    { event_type: "download_completed", path: "/", visitor_id: "b", occurred_at: ago(5) },
    { event_type: "page_view", path: "/download-site", visitor_id: "a", occurred_at: ago(0.2) },
    { event_type: "page_view", path: "/download-site/guides", visitor_id: "a", occurred_at: ago(3) },
    { event_type: "page_view", path: "/download-site", visitor_id: "c", occurred_at: ago(11) },
    { event_type: "page_view", path: "/ads-site", visitor_id: "d", occurred_at: ago(20) },
    { event_type: "page_view", path: "/", visitor_id: "b", occurred_at: ago(30) }, // older than 24h
  ];
  const { sites } = compareSites(rows, NOW);
  const of = (id: string) => sites.find((s) => s.id === id)!.windows;

  it("counts each window cumulatively, per site", () => {
    expect(of("download")[1]).toEqual({ downloads: 1, visitors: 1, pageViews: 1 });
    expect(of("download")[6]).toEqual({ downloads: 1, visitors: 1, pageViews: 2 });
    expect(of("download")[12]).toEqual({ downloads: 1, visitors: 2, pageViews: 3 });
    expect(of("main")[1].downloads).toBe(1);
    expect(of("main")[6].downloads).toBe(2);
    expect(of("main")[24].pageViews).toBe(0); // the 30h-old view is outside every window
    expect(of("ad")[24]).toEqual({ downloads: 0, visitors: 1, pageViews: 1 });
  });

  it("teeth: a download from download.frenzsave.com is never counted as frenzsave.com's", () => {
    const one = compareSites([{ event_type: "download_completed", path: "/download-site", visitor_id: "x", occurred_at: ago(0.1) }], NOW).sites;
    expect(one.find((s) => s.id === "main")!.windows[1].downloads).toBe(0);
    expect(one.find((s) => s.id === "download")!.windows[1].downloads).toBe(1);
  });

  it("has its own admin tab, loaded only when opened, with no timer", () => {
    expect(readFileSync("app/admin/page.tsx", "utf8")).toContain('{ id: "download-sites", label: "Download sites", content: <SiteComparisonLazy /> },');
    const panel = readFileSync("features/admin/site-comparison-panel.tsx", "utf8");
    expect(panel).not.toMatch(/setInterval|refetchInterval/);
  });
});

describe("the read stays on an index (2026-12-06: \"Couldn't read the figures\" — an 8 s statement timeout)", () => {
  it("filters and orders by received_at, never the unindexed occurred_at", () => {
    const src = readFileSync("lib/admin/site-comparison.ts", "utf8");
    const query = src.slice(src.indexOf('.from("analytics_events")'), src.indexOf("CAP,\n  );"));
    expect(query).toContain('.gte("received_at", since)');
    expect(query).toContain('.order("received_at", { ascending: false })');
    expect(query).not.toMatch(/\.(gte|order)\("occurred_at"/);
    // teeth: the old filter is seen
    expect('.gte("occurred_at", since)').toMatch(/\.(gte|order)\("occurred_at"/);
  });
});
