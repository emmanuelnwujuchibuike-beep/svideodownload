import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The admin switch `app-media-saving` (default OFF) must actually stop the native app's saving — not only hide
  a button. OFF: both media routes answer 403 with the app's sentence and never reach extraction, the quota
  or the worker. ON: they proceed. A switch that can't be read counts as OFF.
*/
type Verdict = { ok: true; pro: boolean } | { ok: false; reason: "used_up" | "reward_required" | "unavailable"; limit?: number; resetsAt?: string };
const state = { on: false as boolean | "throw", user: { id: "u1" } as { id: string } | null, plan: "free", freeSave: { ok: true, pro: false } as Verdict };
const claimed = vi.fn();
const extracted = vi.fn();
const proxied = vi.fn();
const charged = vi.fn();

vi.mock("@/lib/platform/flags-store", () => ({
  isEnabled: async (id: string) => {
    expect(id).toBe("app-media-saving");
    if (state.on === "throw") throw new Error("db down");
    return state.on;
  },
}));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => state.plan }));
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => state.user }));
vi.mock("@/lib/security/app-bans", () => ({ isBanned: async () => false, requestIp: () => "1.1.1.1" }));
vi.mock("@/lib/rate-limit", () => ({ clientId: () => "1.1.1.1", metadataLimiter: { limit: async () => ({ success: true, reset: 0 }) } }));
vi.mock("@/lib/worker", () => ({
  hasWorker: true,
  proxyToWorker: async (...a: unknown[]) => {
    proxied(...a);
    return a[0] === "/api/metadata"
      ? Response.json({ ok: true, data: { title: "Clip", platformName: "TikTok", thumbnail: null, durationSeconds: 9, creator: null, formats: [{ formatId: "720", kind: "video", label: "720p", ext: "mp4", filesize: 1, directUrl: "https://cdn.secret/x" }] } })
      : new Response("bytes", { status: 200 });
  },
}));
vi.mock("@/server/extractors", () => ({ getMetadata: async () => extracted() }));
vi.mock("@/lib/api/download-quota", () => ({
  checkDownloadQuota: async (...a: unknown[]) => {
    charged(...a);
    return { allowed: true, used: 1, limit: 30, plan: "free" };
  },
}));

// 0359: Pro, or 5 free saves per account and phone — the counting is proven in supabase/tests/0359_*.pglite.mjs
vi.mock("@/lib/downloads/app-free-saves", async (orig) => ({
  ...(await orig<typeof import("@/lib/downloads/app-free-saves")>()),
  claimAppSave: async (...a: unknown[]) => (claimed(...a), state.freeSave),
  appSaveAllowance: async () => ({ pro: false, freeLimit: 5, freeUsed: 2, resetsAt: "2027-01-01T00:00:00.000Z", rewardAd: true }),
}));

const config = await import("../config/route");
const media = await import("./route");
const file = await import("./file/route");
const LINK = "https://vt.tiktok.com/ZSGxek2mT/";
const preview = () => media.POST(new Request("https://x/api/v1/app/media", { method: "POST", body: JSON.stringify({ url: LINK }), headers: { "content-type": "application/json" } }));
const REWARD = "11111111-2222-4333-8444-555555555555";
const fetchFile = (client = "ios") =>
  file.GET(new Request(`https://x/api/v1/app/media/file?url=${encodeURIComponent(LINK)}&formatId=720&kind=video&t=s1&r=${REWARD}`, { headers: { "x-client": client } }));

describe("app media saving behind the admin switch", () => {
  beforeEach(() => {
    state.on = false;
    state.user = { id: "u1" };
    state.plan = "free";
    state.freeSave = { ok: true, pro: false };
    [extracted, proxied, charged, claimed].forEach((f) => f.mockClear());
  });

  it("OFF (the default): config says no, both routes refuse with the app's sentence and touch nothing", async () => {
    expect((await (await config.GET(new Request("https://x"))).json()).data).toEqual({
      mediaSaving: false,
      saves: { pro: false, freeLimit: 5, freeUsed: 2, resetsAt: "2027-01-01T00:00:00.000Z", rewardAd: true },
      // Multiple links: the website's batch policy for this plan (defaults here — no admin settings in the test)
      multiLinks: { enabled: true, sourceLimit: 3, fetchConcurrency: 2, upsellMessage: "Pro supports up to 6 sources per batch with unlimited batch downloads and no reward ads." },
    });
    for (const res of [await preview(), await fetchFile()]) {
      expect(res.status).toBe(403);
      expect((await res.json()).error.message).toMatch(/can't save media from other apps or sites/);
    }
    expect(proxied).not.toHaveBeenCalled();
    expect(charged).not.toHaveBeenCalled();
    expect(claimed).not.toHaveBeenCalled();
  });

  it("a switch that can't be read counts as OFF", async () => {
    state.on = "throw";
    expect((await preview()).status).toBe(403);
    expect((await (await config.GET(new Request("https://x"))).json()).data.mediaSaving).toBe(false);
  });

  it("ON: previews without leaking CDN addresses; Pro is charged to its plan's limit", async () => {
    state.on = true;
    const res = await preview();
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(body).toContain("720p");
    expect(body).not.toContain("cdn.secret");

    state.plan = "pro";
    const f = await fetchFile();
    expect(f.status).toBe(200);
    expect(charged).toHaveBeenCalledWith(expect.anything(), "1.1.1.1", "s1", null, `${LINK}|720|video`, "u1", null, null);
    expect(claimed).not.toHaveBeenCalled();
  });

  it("🔴 0365: a free member is NOT held to the website's limit (the owner set it to 0) — only to the app's month", async () => {
    state.on = true;
    expect((await fetchFile()).status).toBe(200);
    expect(charged).not.toHaveBeenCalled();
    expect(claimed).toHaveBeenCalledWith("u1", null, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), REWARD);
  });

  it("🔴 0365: used up → 402 with when they come back (no upgrade words on iPhone), and no bytes", async () => {
    state.on = true;
    state.freeSave = { ok: false, reason: "used_up", limit: 5, resetsAt: "2027-01-01T00:00:00.000Z" };
    const f = await fetchFile("ios");
    expect(f.status).toBe(402);
    const msg = (await f.json()).error.message as string;
    expect(msg).toBe("You've used this month's 5 free saves. They come back on 1 Jan.");
    const a = await fetchFile("android");
    expect((await a.json()).error.message).toMatch(/Pro members save without a monthly limit/);
    expect(proxied).not.toHaveBeenCalled();
  });

  it("🔴 0365: no watched reward ad → 402 reward_required, and no bytes", async () => {
    state.on = true;
    state.freeSave = { ok: false, reason: "reward_required" };
    const f = await fetchFile();
    expect(f.status).toBe(402);
    expect((await f.json()).error.code).toBe("reward_required");
    expect(proxied).not.toHaveBeenCalled();
  });

  it("the free save fails closed when it can't be counted", async () => {
    state.on = true;
    state.freeSave = { ok: false, reason: "unavailable" };
    expect((await fetchFile()).status).toBe(503);
    expect(proxied).not.toHaveBeenCalled();
  });

  it("signed out is refused even when ON", async () => {
    state.on = true;
    state.user = null;
    expect((await preview()).status).toBe(401);
    expect((await fetchFile()).status).toBe(401);
  });
});
