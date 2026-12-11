import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { EligibleAd } from "./eligibility";
import { parseCatalog } from "./offer";
import { bundledPool } from "./reward-bundle";
import type { Pool } from "./serving-state";

const ad = (cr: string, mediaType: EligibleAd["mediaType"]): EligibleAd =>
  ({ c: `c-${cr}`, cr, slot: null, mediaType, media: "m", thumb: null, url: "u", headline: null, body: null, sponsor: "s", duration: 10, w: null, h: null, start: "", end: "", pages: [] }) as EligibleAd;
const rules = { slotCount: 50 } as unknown as Pool["rules"];
const pools: Record<string, Pool> = {
  download_completed_interstitial: { ads: [ad("img", "image"), ad("dc", "video")], rules },
  hd_download_reward: { ads: [ad("hd", "video")], rules },
  batch_download_reward: { ads: [], rules: null },
  feed_banner: { ads: [ad("feed", "video")], rules },
};
const poolOf = (p: string): Pool => pools[p] ?? { ads: [], rules: null };

describe("the download reward bundle", () => {
  it("Download complete plays the HD / Batch reward videos too, its own first", () => {
    const { pool, source } = bundledPool("download_completed_interstitial", poolOf);
    expect(pool.ads.map((a) => a.cr)).toEqual(["img", "dc", "hd"]);
    expect(source.get("hd")).toBe("hd_download_reward");
  });

  it("an unlock gate takes the Download complete videos but never an image", () => {
    const { pool, source } = bundledPool("batch_download_reward", poolOf);
    expect(pool.ads.map((a) => a.cr)).toEqual(["dc", "hd"]);
    expect(pool.rules).toBe(rules);
    expect(source.get("dc")).toBe("download_completed_interstitial");
  });

  it("a placement outside the bundle is untouched", () => {
    expect(bundledPool("feed_banner", poolOf).pool.ads.map((a) => a.cr)).toEqual(["feed"]);
  });

  it("advertisers are offered ONE reward product: batch and download complete are not sold apart", () => {
    const placements = ["hd_download_reward", "batch_download_reward", "download_completed_interstitial", "feed_banner"].map((code) => ({ code, format_code: "X" }));
    const cat = parseCatalog({ v: 1, settings: { max_placements_per_application: 1, default_slot_count: 50 }, formats: [], placements, durations: [], prices: [], promotions: [] });
    expect(cat?.placements.map((p) => p.code)).toEqual(["hd_download_reward", "feed_banner"]);
  });

  it("the moments read the bundle and report events by the ad's own placement", () => {
    const src = readFileSync("features/ads-platform/serve/self-moments.tsx", "utf8");
    expect(src).toContain("bundledPool(placement");
    expect(src).toContain("REWARD_EVENT_PLACEMENTS.has(");
  });
});
