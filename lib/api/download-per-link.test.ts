import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-28: "pro users limit should follow admin set up — admin set to 500 yet it says limit in just 5.
  Download should be counting by links, if a link has 20 medias it is still 1." The real checkDownloadQuota against an
  in-memory Redis.
*/
const store = new Map<string, number>();
let plan: "free" | "pro" = "free";

vi.mock("@upstash/redis", () => {
  class FakeRedis {
    static fromEnv() {
      return new FakeRedis();
    }
    async exists(k: string) {
      return store.has(k) ? 1 : 0;
    }
    async incr(k: string) {
      const v = (store.get(k) ?? 0) + 1;
      store.set(k, v);
      return v;
    }
    async expire() {
      return 1;
    }
    async set(k: string, v: number) {
      store.set(k, v);
      return "OK";
    }
  }
  return { Redis: FakeRedis };
});
vi.mock("@upstash/ratelimit", () => {
  class Ratelimit {
    static slidingWindow() {
      return {};
    }
    async limit() {
      return { success: true, reset: 0 };
    }
  }
  return { Ratelimit };
});
// admin set: free 5 a day, Pro 500 a day
vi.mock("@/lib/monetization/plan", () => ({
  getUserPlan: async () => plan,
  getPlanLimits: async () => ({ free: { dailyDownloads: 5 }, pro: { dailyDownloads: 500 }, business: { dailyDownloads: 10000 } }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));

beforeEach(() => {
  store.clear();
  plan = "free";
  vi.resetModules();
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake");
  vi.stubEnv("RATE_LIMIT_ENABLED", "true");
});
afterEach(() => vi.unstubAllEnvs());

const req = () => new Request("https://frenzsave.com/api/download");

describe("downloads are counted by link", () => {
  it("a link with 20 media is ONE download — every item saves, and only one unit is spent", async () => {
    const { checkDownloadQuota } = await import("@/lib/api/download-quota");
    const story = "https://www.snapchat.com/@creator/story?share_id=abc";
    for (let i = 0; i < 20; i++) {
      const q = await checkDownloadQuota(req(), "2.2.2.2", `t-item-${i}`, null, `${story}|snap-${i}|video`);
      expect(q.allowed, `item ${i}`).toBe(true);
    }
    // 4 more DIFFERENT links still fit in a cap of 5 → the 20 items spent exactly one
    for (let i = 0; i < 4; i++) {
      expect((await checkDownloadQuota(req(), "2.2.2.2", `t-other-${i}`, null, `https://www.tiktok.com/@a/video/${i}|f|video`)).allowed).toBe(true);
    }
    // teeth: the sixth distinct link is over the cap
    expect((await checkDownloadQuota(req(), "2.2.2.2", "t-six", null, "https://www.tiktok.com/@a/video/99|f|video")).allowed).toBe(false);
  });

  it("the same link with a tracking query or trailing slash is still the same link", async () => {
    const { linkOf } = await import("@/lib/api/download-quota");
    expect(linkOf("https://www.instagram.com/reel/ABC/?igsh=xyz|f|video")).toBe(linkOf("https://instagram.com/reel/ABC|g|video"));
    expect(linkOf("https://x.com/u/status/1?s=20|f|video")).toBe(linkOf("https://x.com/u/status/1|f|video"));
    expect(linkOf("https://www.tiktok.com/@a/video/1|f|video")).not.toBe(linkOf("https://www.tiktok.com/@a/video/2|f|video"));
  });

  it("a Pro member gets the admin-set limit (500), not the free one", async () => {
    plan = "pro";
    const { checkDownloadQuota } = await import("@/lib/api/download-quota");
    const q = await checkDownloadQuota(req(), "3.3.3.3", "t-pro", null, "https://www.tiktok.com/@a/video/1|f|video", "pro-user-id");
    expect(q.plan).toBe("pro");
    expect(q.limit).toBe(500);
    for (let i = 2; i <= 50; i++) {
      expect((await checkDownloadQuota(req(), "3.3.3.3", `t-${i}`, null, `https://www.tiktok.com/@a/video/${i}|f|video`, "pro-user-id")).allowed).toBe(true);
    }
  });
});
