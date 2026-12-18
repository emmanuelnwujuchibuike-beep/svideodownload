import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  A group's photo is set from the app with the Bearer sign-in, and must be a picture uploaded to Frenz storage — the
  same rule as the chat wallpaper, so a group can't point every member's app at an outside address.
*/
const calls: { avatar: unknown[] } = { avatar: [] };
let user: { id: string } | null = null;
vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: vi.fn(async () => ({ supabase: {}, user, via: "bearer" })) }));
vi.mock("@/lib/social/messages", async (orig) => ({
  ...(await orig<typeof import("@/lib/social/messages")>()),
  setGroupAvatar: vi.fn(async (_id: string, _u: string, url: string | null) => (calls.avatar.push(url), { ok: true })),
  getConversation: vi.fn(async () => ({ id: CONV, type: "group", title: "Crew", avatarUrl: "https://media.frenzsave.com/u1/image/g.jpg", other: null, viewerRole: "owner", onlyAdminsCanSend: false, disappearAfterSeconds: null, theme: null, wallpaperUrl: null })),
}));

import { GET, PATCH } from "./route";

const CONV = "0f0e1d2c-3b4a-4596-8877-665544332211";
const ctx = { params: Promise.resolve({ id: CONV }) };
const req = (method: string, body?: unknown) =>
  new Request(`https://www.frenzsave.com/api/conversations/${CONV}`, { method, headers: { Authorization: "Bearer jwt-app", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
  user = { id: "u1" };
  calls.avatar = [];
  process.env.R2_PUBLIC_BASE_URL = "https://media.frenzsave.com";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
});

describe("group photo", () => {
  it("is in the settings the app reads", async () => {
    const res = await GET(req("GET"), ctx);
    expect(((await res.json()) as { avatarUrl: string }).avatarUrl).toBe("https://media.frenzsave.com/u1/image/g.jpg");
  });
  it("saves an uploaded photo, and clears with null", async () => {
    expect((await PATCH(req("PATCH", { avatarUrl: "https://media.frenzsave.com/u1/image/g.jpg" }), ctx)).status).toBeLessThan(300);
    expect((await PATCH(req("PATCH", { avatarUrl: null }), ctx)).status).toBeLessThan(300);
    expect(calls.avatar).toEqual(["https://media.frenzsave.com/u1/image/g.jpg", null]);
  });
  it("refuses a photo from anywhere else (teeth)", async () => {
    expect((await PATCH(req("PATCH", { avatarUrl: "https://evil.example/g.jpg" }), ctx)).status).toBe(400);
    expect(calls.avatar).toEqual([]);
  });
  it("401s with no member", async () => {
    user = null;
    expect((await PATCH(req("PATCH", { avatarUrl: null }), ctx)).status).toBe(401);
  });
});
