import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The admin switch `app-media-saving` (default OFF) must actually stop the native app's saving — not only hide
  a button. OFF: both media routes answer 403 with the app's sentence and never reach extraction, the quota
  or the worker. ON: they proceed. A switch that can't be read counts as OFF.
*/
const state = { on: false as boolean | "throw", user: { id: "u1" } as { id: string } | null, freeSave: { ok: true, pro: false } as { ok: true; pro: boolean } | { ok: false; reason: "used_up" | "unavailable" } };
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
  appSaveAllowance: async () => ({ pro: false, freeLimit: 5, freeUsed: 2 }),
}));

const config = await import("../config/route");
const media = await import("./route");
const file = await import("./file/route");
const LINK = "https://vt.tiktok.com/ZSGxek2mT/";
const preview = () => media.POST(new Request("https://x/api/v1/app/media", { method: "POST", body: JSON.stringify({ url: LINK }), headers: { "content-type": "application/json" } }));
const fetchFile = () => file.GET(new Request(`https://x/api/v1/app/media/file?url=${encodeURIComponent(LINK)}&formatId=720&kind=video&t=s1`));

describe("app media saving behind the admin switch", () => {
  beforeEach(() => {
    state.on = false;
    state.user = { id: "u1" };
    state.freeSave = { ok: true, pro: false };
    [extracted, proxied, charged, claimed].forEach((f) => f.mockClear());
  });

  it("OFF (the default): config says no, both routes refuse with the app's sentence and touch nothing", async () => {
    expect((await (await config.GET(new Request("https://x"))).json()).data).toEqual({
      mediaSaving: false,
      saves: { pro: false, freeLimit: 5, freeUsed: 2 },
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

  it("ON: previews without leaking CDN addresses, and charges the file to the member's limit", async () => {
    state.on = true;
    const res = await preview();
    expect(res.status).toBe(200);
    const body = JSON.stringify(await res.json());
    expect(body).toContain("720p");
    expect(body).not.toContain("cdn.secret");

    const f = await fetchFile();
    expect(f.status).toBe(200);
    expect(charged).toHaveBeenCalledWith(expect.anything(), "1.1.1.1", "s1", null, `${LINK}|720|video`, "u1", null, null);
  });

  it("🔴 0359: a free member whose free saves are used up gets 402 and no bytes", async () => {
    state.on = true;
    state.freeSave = { ok: false, reason: "used_up" };
    const f = await fetchFile();
    expect(f.status).toBe(402);
    expect((await f.json()).error.message).toMatch(/used your 5 free saves/);
    expect(proxied).not.toHaveBeenCalled();
  });

  it("0359: the free save is claimed for this member, link and format (and fails closed)", async () => {
    state.on = true;
    expect((await fetchFile()).status).toBe(200);
    expect(claimed).toHaveBeenCalledWith("u1", null, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
    state.freeSave = { ok: false, reason: "unavailable" };
    proxied.mockClear();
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
