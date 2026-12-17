import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  The native app signs in with a Bearer token, not the website cookie. Friends, friend actions, suggestions and
  Explore must accept it (getRequestUser / getRequestSupabase) — before this they answered as signed out.
*/
const viewer = { id: "11111111-1111-4111-8111-111111111111" as string | null };
const sent = vi.fn();

vi.mock("@/lib/auth/request-user", () => ({ getRequestUser: async () => (viewer.id ? { id: viewer.id } : null) }));
vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: async () => ({ supabase: {}, user: viewer.id ? { id: viewer.id } : null, via: "bearer" }) }));
vi.mock("@/lib/rate-limit", () => ({ assistantLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/social/people/engine", () => ({ bumpSuggestionVersion: async () => undefined, peopleYouMayKnow: async (id: string) => [{ id: `for-${id}` }] }));
vi.mock("@/lib/social/friends", () => ({
  friendsOverview: async (id: string) => ({ viewer: { id }, friends: [], incoming: [], outgoing: [], activity: [] }),
  runFriendRemindersSoon: () => undefined,
  sendFriendRequest: async (...a: unknown[]) => {
    sent(...a);
    return { ok: true, state: "outgoing" };
  },
  respondToFriendRequest: async () => ({ ok: true, state: "friends" }),
  cancelFriendRequest: async () => ({ ok: true, state: "none" }),
  unfriend: async () => ({ ok: true, state: "none" }),
  friendshipState: async () => "outgoing",
}));
vi.mock("@/lib/social/feed", () => ({ getFeed: async (o: { viewerId: string | null }) => [{ viewer: o.viewerId }] }));

const friends = await import("./route");
const friend = await import("./[id]/route");
const suggestions = await import("../people/suggestions/route");
const explore = await import("../explore/route");
const OTHER = "22222222-2222-4222-8222-222222222222";
const bearer = (url: string, init: RequestInit = {}) => new Request(url, { ...init, headers: { Authorization: "Bearer t", "content-type": "application/json" } });

describe("friends & explore with the app's Bearer sign-in", () => {
  beforeEach(() => {
    viewer.id = "11111111-1111-4111-8111-111111111111";
    sent.mockClear();
  });

  it("lists the member's friends, suggests people, and knows who is viewing Explore", async () => {
    expect((await (await friends.GET(bearer("https://x/api/friends"))).json()).viewer.id).toBe(viewer.id);
    expect((await (await suggestions.GET(bearer("https://x/api/people/suggestions"))).json()).people[0].id).toBe(`for-${viewer.id}`);
    expect((await (await explore.GET(bearer("https://x/api/explore"))).json()).posts[0].viewer).toBe(viewer.id);
  });

  it("sends and cancels a friend request as that member", async () => {
    const res = await friend.POST(bearer(`https://x/api/friends/${OTHER}`, { method: "POST", body: JSON.stringify({ action: "request", source: "search" }) }), { params: Promise.resolve({ id: OTHER }) });
    expect(res.status).toBe(200);
    expect(sent).toHaveBeenCalledWith(viewer.id, OTHER, undefined, "search");
    const del = await friend.DELETE(bearer(`https://x/api/friends/${OTHER}`, { method: "DELETE" }), { params: Promise.resolve({ id: OTHER }) });
    expect((await del.json()).state).toBe("none");
  });

  it("signed out is still refused", async () => {
    viewer.id = null;
    const res = await friend.POST(bearer(`https://x/api/friends/${OTHER}`, { method: "POST", body: JSON.stringify({ action: "request" }) }), { params: Promise.resolve({ id: OTHER }) });
    expect(res.status).toBe(401);
    expect((await suggestions.GET(bearer("https://x/api/people/suggestions"))).status).toBe(401);
  });
});
