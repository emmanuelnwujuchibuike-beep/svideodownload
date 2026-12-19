import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { __resetSelfAds, adAt, HOUSE_PROMOS, houseSlot, ingestRequest, loadSelfAds, parsePayload, planSeesFeedAd, poolFor, withAds, type SelfAd, type SelfPayload } from "./self-ads";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const ad = (over: Partial<SelfAd> = {}): SelfAd => ({ c: "c1", cr: "cr1", mediaType: "image", media: "https://media.frenzsave.com/a.jpg", thumb: null, url: "https://shop.example/", headline: "Shoes", body: null, sponsor: "Shop", duration: null, w: 1080, h: 1350, start: "2026-12-01T00:00:00Z", end: "2026-12-31T00:00:00Z", pages: [], ...over });
const payload = (ads: SelfAd[], over: Partial<SelfPayload> = {}): SelfPayload => ({ v: 1, enabled: true, b: 1, placements: { feed_banner: { pages: ["feed"], rules: { maxDurationSeconds: 30 }, ads } }, ...over });

describe("Frenz's own ads in the app", () => {
  beforeEach(() => __resetSelfAds());

  it("serves only ads live now, on this page, with a safe link", () => {
    const pool = poolFor(
      payload([
        ad({ cr: "ok" }),
        ad({ cr: "ended", end: "2026-12-10T00:00:00Z" }),
        ad({ cr: "later", start: "2026-12-20T00:00:00Z" }),
        ad({ cr: "otherpage", pages: ["reels"] }),
        ad({ cr: "placed", locs: [{ country: "NG" }] }),
        ad({ cr: "http", url: "http://shop.example/" }),
        ad({ cr: "long", mediaType: "video", duration: 60 }),
        ad({ cr: "short", mediaType: "video", duration: 15 }),
      ]),
      "feed_banner",
      "feed",
      NOW,
    );
    expect(pool.map((a) => a.cr)).toEqual(["ok", "short"]);
  });

  it("the admin switch, an unscoped page and a failed creative serve nothing", () => {
    expect(poolFor(payload([ad()], { enabled: false }), "feed_banner", "feed", NOW)).toEqual([]);
    expect(poolFor(payload([ad()]), "feed_banner", "reels", NOW)).toEqual([]);
    expect(poolFor(payload([ad()]), "feed_banner", "feed", NOW, new Set(["cr1"]))).toEqual([]);
    expect(poolFor(null, "feed_banner", "feed", NOW)).toEqual([]);
  });

  it("Business sees no ad; free and Pro see the Feed ad (lib/monetization/plan-ads.ts)", () => {
    expect(planSeesFeedAd("business")).toBe(false);
    expect(planSeesFeedAd("pro")).toBe(true);
    expect(planSeesFeedAd("free")).toBe(true);
    const web = readFileSync(resolve(__dirname, "../../../../../lib/monetization/plan-ads.ts"), "utf8");
    expect(web).toMatch(/"feed_inline"/); // the website still lets Pro see the Feed ad
  });

  it("places a card after every N posts, never at the end, and rotates without repeats", () => {
    const posts = Array.from({ length: 17 }, (_, i) => ({ id: `p${i}` }));
    const rows = withAds(posts, 8);
    expect(rows.map((r) => r.id).filter((id) => id.startsWith("ad:"))).toEqual(["ad:8", "ad:16"]);
    expect(withAds(posts.slice(0, 8), 8).some((r) => r.kind === "ad")).toBe(false);
    expect(withAds(posts, null).length).toBe(17);
    expect([0, 1, 2].map((n) => adAt(["a", "b"], n, 1))).toEqual(["b", "a", "b"]);
    expect(adAt([], 0, 0)).toBeNull();
  });

  it("loads once per 5-minute bucket and fails empty", async () => {
    const f = vi.fn(async () => ({ ok: true, json: async () => payload([ad()]) }) as unknown as Response);
    await loadSelfAds("https://www.frenzsave.com", NOW, f);
    await loadSelfAds("https://www.frenzsave.com", NOW + 1000, f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((f.mock.calls[0] as unknown[])[0])).toMatch(/\/api\/ads\/self\?b=\d+$/);
    __resetSelfAds();
    expect(await loadSelfAds("x", NOW, (async () => { throw new Error("offline"); }) as typeof fetch)).toBeNull();
    expect(parsePayload({ v: 2 })).toBeNull();
  });

  it("counts through the website's RPCs, and house slots are names the RPC accepts", () => {
    const r = ingestRequest("https://x.supabase.co", "anon", "track_ad_events", [{ t: "impression" }], null);
    expect(r.url).toBe("https://x.supabase.co/rest/v1/rpc/track_ad_events");
    expect(JSON.parse(String(r.init.body))).toEqual({ p_rows: [{ t: "impression" }] });
    for (const p of HOUSE_PROMOS) expect(houseSlot(p.id)).toMatch(/^[a-z0-9_]{1,40}$/);
  });

  it("house cards open only in-app screens and sell nothing (App Store 3.1.1)", () => {
    for (const p of HOUSE_PROMOS) {
      expect(p.route.startsWith("/")).toBe(true);
      expect(`${p.title} ${p.body} ${p.cta}`).not.toMatch(/\$|price|buy|subscribe|upgrade|pro\b|website|advertis/i);
      const file = `${p.route.slice(1)}.tsx`;
      expect(() => readFileSync(resolve(__dirname, "../../app", file)), file).not.toThrow();
    }
  });
});
