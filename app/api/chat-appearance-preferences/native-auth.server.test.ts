import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The app's "Only you" chat wallpaper: this route resolves the member through getRequestSupabase, so the app's Bearer
  token works (and the web cookie still does), and a wallpaper must be a picture in Frenz storage.
*/
const state: { user: { id: string } | null; upserts: unknown[] } = { user: null, upserts: [] };
const table = {
  select: () => table,
  eq: () => table,
  maybeSingle: async () => ({ data: null, error: null }),
  upsert: async (row: unknown) => (state.upserts.push(row), { error: null }),
};
vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: vi.fn(async () => ({ supabase: { from: () => table }, user: state.user, via: "bearer" })) }));
// Fails the test if the route reaches for the cookie-only client again.
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("cookie-only client used");
  },
}));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => "free", planRank: () => 0 }));

import { GET, PATCH } from "./route";

const CONV = "0f0e1d2c-3b4a-4596-8877-665544332211";
const req = (method: string, body?: unknown) =>
  new Request(`https://www.frenzsave.com/api/chat-appearance-preferences?conversationId=${CONV}`, { method, headers: { Authorization: "Bearer jwt-app", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
  state.user = null;
  state.upserts = [];
  process.env.R2_PUBLIC_BASE_URL = "https://media.frenzsave.com";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
});

describe("personal chat appearance accepts the app's Bearer sign-in", () => {
  it("reads as the Bearer member, and 401s with no member", async () => {
    expect((await GET(req("GET"))).status).toBe(401);
    state.user = { id: "u1" };
    expect((await GET(req("GET"))).status).toBe(200);
  });
  it("saves a wallpaper from Frenz storage", async () => {
    state.user = { id: "u1" };
    const res = await PATCH(req("PATCH", { conversationId: CONV, wallpaperUrl: "https://media.frenzsave.com/u1/image/w.jpg" }));
    expect(res.status).toBeLessThan(300);
  });
  it("refuses a wallpaper from anywhere else (teeth)", async () => {
    state.user = { id: "u1" };
    const res = await PATCH(req("PATCH", { conversationId: CONV, wallpaperUrl: "https://evil.example/w.jpg" }));
    expect(res.status).toBe(400);
    expect(state.upserts).toEqual([]);
  });
});
