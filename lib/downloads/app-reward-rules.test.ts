import { describe, expect, it } from "vitest";

import { ADMOB_MIN_SECONDS, campaignSeconds, decideGrant, pickRewardCampaign, rewardCampaigns } from "./app-reward-rules";

const T0 = Date.parse("2026-12-19T12:00:00Z");
const ad = (o: Record<string, unknown> = {}) => ({
  c: "camp-1", cr: "cr-1", slot: null, mediaType: "video", media: "https://cdn.test/v.mp4", thumb: "https://cdn.test/p.jpg",
  url: "https://brand.test", headline: "Hi", body: null, sponsor: "Brand", duration: 20, w: 1080, h: 1920,
  start: "2026-12-01T00:00:00Z", end: "2027-01-01T00:00:00Z", pages: [], ...o,
});
const payload = (ads: unknown[], enabled = true) => ({ enabled, placements: { feed_banner: { ads }, under_download: { ads } } }) as never;

describe("reward ad: which Frenz campaign plays", () => {
  it("live video campaigns only, each once across placements", () => {
    const list = rewardCampaigns(payload([ad(), ad({ cr: "img", mediaType: "image" })]), T0);
    expect(list.map((c) => c.creativeId)).toEqual(["cr-1"]);
    expect(list[0]).toMatchObject({ id: "camp-1", videoUrl: "https://cdn.test/v.mp4", advertiser: "Brand" });
  });
  it("🔴 teeth: off switch, ended, place-targeted or non-https campaigns never play", () => {
    expect(rewardCampaigns(payload([ad()], false), T0)).toEqual([]);
    expect(rewardCampaigns(payload([ad({ end: "2026-12-10T00:00:00Z" })]), T0)).toEqual([]);
    expect(rewardCampaigns(payload([ad({ locs: [{ country: "NG" }] })]), T0)).toEqual([]);
    expect(rewardCampaigns(payload([ad({ media: "http://cdn.test/v.mp4" })]), T0)).toEqual([]);
    expect(pickRewardCampaign(payload([]), T0)).toBeNull();
  });
  it("the campaign plays the admin's seconds, never longer than the video", () => {
    expect(campaignSeconds(15, 30)).toBe(15);
    expect(campaignSeconds(15, 8)).toBe(8);
    expect(campaignSeconds(15, null)).toBe(15);
  });
});

describe("reward ad: when it is granted", () => {
  const row = (o: Record<string, unknown> = {}) => ({ status: "started", source: null, campaign_id: null, created_at: new Date(T0).toISOString(), expires_at: new Date(T0 + 30 * 60e3).toISOString(), ...o }) as never;
  const at = (s: number) => T0 + s * 1000;
  const opts = (s: number, requireAdmobSsv = false) => ({ requireAdmobSsv, minCampaign: 15, now: at(s) });
  it("AdMob after it ran its minimum; 🔴 not straight away", () => {
    expect(decideGrant(row(), { source: "admob" }, opts(ADMOB_MIN_SECONDS))).toEqual({ grant: true, source: "admob" });
    expect(decideGrant(row(), { source: "admob" }, opts(1))).toMatchObject({ grant: false, reason: "too_soon" });
  });
  it("🔴 with SSV required, only Google's callback grants AdMob", () => {
    expect(decideGrant(row(), { source: "admob" }, opts(60, true))).toMatchObject({ grant: false, reason: "pending_ssv" });
    expect(decideGrant(row({ status: "granted", source: "admob_ssv" }), { source: "admob" }, opts(60, true))).toEqual({ grant: true, source: "admob_ssv" });
  });
  it("🔴 a Frenz campaign: the one offered, for its seconds", () => {
    const r = row({ campaign_id: "camp-1" });
    expect(decideGrant(r, { source: "campaign", campaignId: "camp-1" }, opts(15))).toEqual({ grant: true, source: "campaign" });
    expect(decideGrant(r, { source: "campaign", campaignId: "camp-1" }, opts(5))).toMatchObject({ grant: false, reason: "too_soon", retryAfter: 10 });
    expect(decideGrant(r, { source: "campaign", campaignId: "other" }, opts(60))).toMatchObject({ grant: false, reason: "wrong_campaign" });
  });
  it("🔴 no ad only when no campaign was offered", () => {
    expect(decideGrant(row(), { source: "none" }, opts(0))).toEqual({ grant: true, source: "none" });
    expect(decideGrant(row({ campaign_id: "camp-1" }), { source: "none" }, opts(60))).toMatchObject({ grant: false, reason: "ad_available" });
  });
  it("teeth: expired or unknown source is refused", () => {
    expect(decideGrant(row(), { source: "admob" }, opts(31 * 60))).toMatchObject({ grant: false, reason: "expired" });
    expect(decideGrant(row(), { source: "magic" }, opts(60))).toMatchObject({ grant: false, reason: "bad_source" });
  });
});
