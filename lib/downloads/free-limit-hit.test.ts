import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ plan: "free", counts: {} as Record<string, [number, number]> }));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => state.plan }));
vi.mock("@/lib/downloads/audience-limits-server", () => ({ freeLimitsFor: async () => ({ downloads: 5, weeklyDownloads: 20, batches: 1, sources: 1 }) }));
vi.mock("@/lib/geo/limit-region", () => ({ limitRegion: () => ({ country: null }) }));
vi.mock("@/lib/rate-limit", () => ({ peekDaily: async (k: string) => state.counts[k]?.[0] ?? 0, peekWeekly: async (k: string) => state.counts[k]?.[1] ?? 0 }));
vi.mock("@/lib/api/download-quota", () => ({ phoneCounterKeys: (d: string | null, f: string | null) => [...(d ? [`dl:phone:dev:${d}`] : []), ...(f ? [`dl:phone:fp:${f}`] : [])] }));

const { freeLimitHit, overLimit } = await import("./free-limit-hit");
const req = new Request("https://www.frenzsave.com/api/metadata");
const src = (f: string) => readFileSync(f, "utf8");

describe("a free account at its limit cannot even fetch (owner 2026-12-19)", () => {
  it("reads the account's AND the phone's counters on the server — a new account on the same phone stays locked", async () => {
    state.plan = "free";
    state.counts = { "dl:u:me": [5, 5] };
    expect(await freeLimitHit({ request: req, userId: "me" })).toBe("day");
    state.counts = { "dl:phone:fp:hw": [5, 5] }; // a fresh account, a cleared browser — the phone's fingerprint still counts
    expect(await freeLimitHit({ request: req, userId: "new", device: "fresh-id", fingerprint: "hw" })).toBe("day");
    state.counts = { "dl:u:me": [1, 20] };
    expect(await freeLimitHit({ request: req, userId: "me" })).toBe("week");
    state.counts = { "dl:u:me": [4, 4] };
    expect(await freeLimitHit({ request: req, userId: "me" })).toBeNull();
  });

  it("never holds Pro or Business", async () => {
    state.counts = { "dl:u:me": [99, 99] };
    state.plan = "pro";
    expect(await freeLimitHit({ request: req, userId: "me" })).toBeNull();
    state.plan = "business";
    expect(await freeLimitHit({ request: req, userId: "me" })).toBeNull();
  });

  it("0 means no daily cap, null no weekly cap — the download route's own rules", () => {
    expect(overLimit(100, 0, { downloads: 0, weeklyDownloads: null })).toBeNull();
    expect(overLimit(3, 3, { downloads: 3, weeklyDownloads: null })).toBe("day");
  });

  it("the preview route refuses before the proxy and the extractor; the browser opens the sheet, never an ad", () => {
    const route = src("app/api/metadata/route.ts");
    const refuse = route.indexOf('code: "DOWNLOAD_LIMIT"');
    expect(refuse).toBeGreaterThan(0);
    expect(refuse).toBeLessThan(route.indexOf("proxyToWorker("));
    expect(refuse).toBeLessThan(route.indexOf("getMetadata(parsed.data.url)"));
    const hook = src("features/downloader/use-downloader.ts");
    expect(hook).toMatch(/err\.code === "DOWNLOAD_LIMIT"[\s\S]{0,200}markLimitReached\(period\);\s*requestUpgradeSheet\(period\);\s*setState\(initialState\)/);
    // teeth: a hook that shows the error card instead fails
    expect('if (err.code === "DOWNLOAD_LIMIT") { setState({ status: "error" }) }').not.toMatch(/markLimitReached\(period\);\s*requestUpgradeSheet/);
  });

  it("at the limit nothing in History plays — every way History opens the player asks first", () => {
    const g = src("features/history/media-gallery.tsx");
    const plays = g.match(/openPlayerQueue(WithAds)?\(sorted, idx/g) ?? [];
    expect(plays.length).toBeGreaterThanOrEqual(3);
    // openAt goes through the gate; the two direct opens are inside historyLocked().then
    expect(g).toMatch(/const openAt = \(idx: number\) => \{\s*haptic\("light"\);\s*void historyLocked\(\)\.then\(\(locked\) => \{\s*if \(!locked\) playAt\(idx\);/);
    expect(g.match(/historyLocked\(\)\.then\(\(locked\) => !locked && openPlayerQueue\(sorted, idx\)\)/g)).toHaveLength(2);
    const ls = src("features/downloads/limit-state.ts");
    expect(ls).toMatch(/requestUpgradeSheet\(\{ period: p, history: true \}\)/);
    expect(src("features/monetization/upgrade-pro-sheet.tsx")).toMatch(/Upgrade to Pro to watch your History/);
  });
});
