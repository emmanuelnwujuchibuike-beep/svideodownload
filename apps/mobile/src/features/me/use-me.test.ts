import { describe, expect, it, vi } from "vitest";

import { createApi } from "@/lib/api";

import { loadMe } from "./use-me";

// vi.mock is hoisted above the imports by vitest.
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("@/lib/supabase", () => ({ getAccessToken: async () => null }));

const ME = {
  authenticated: true,
  userId: "u1",
  handle: "chris",
  profile: { displayName: "Chris", avatarUrl: null, isVerified: false },
  plan: "free",
  isPremium: false,
  isBusiness: false,
  showAds: true,
  limits: { dailyDownloads: 10, batch: 1, apiDailyLimit: 0 },
};

describe("Me screen data (/api/v1/app/me through the shared SDK)", () => {
  it("sends the session token as a Bearer header and returns the server's data", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      seen.push({ url, headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ ok: true, data: ME }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const api = createApi({ baseUrl: "https://www.frenzsave.com", getToken: () => "jwt-abc", fetch: fetchMock as unknown as typeof fetch });

    const state = await loadMe(api);

    expect(state).toEqual({ status: "ready", me: ME });
    expect(seen[0]?.url).toBe("https://www.frenzsave.com/api/v1/app/me");
    expect(seen[0]?.headers.Authorization).toBe("Bearer jwt-abc");
    expect(seen[0]?.headers["X-Client"]).toBe("ios");
  });

  it("sends no Authorization header when signed out", async () => {
    let headers: Record<string, string> = {};
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      headers = init.headers as Record<string, string>;
      return new Response(JSON.stringify({ ok: true, data: { ...ME, authenticated: false } }), { status: 200 });
    });
    const api = createApi({ baseUrl: "https://www.frenzsave.com", getToken: () => null, fetch: fetchMock as unknown as typeof fetch });
    await loadMe(api);
    expect(headers.Authorization).toBeUndefined();
  });

  it("turns a server error into an error state with plain copy, never fake data", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: false, error: { code: "unauthorized", message: "x" } }), { status: 401 }));
    const api = createApi({ baseUrl: "https://www.frenzsave.com", getToken: () => "t", fetch: fetchMock as unknown as typeof fetch });
    const state = await loadMe(api);
    expect(state).toMatchObject({ status: "error", code: "unauthorized" });
  });
});
