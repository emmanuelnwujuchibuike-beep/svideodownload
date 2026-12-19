import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Tapping a post in the native app opens it (feed-item) and its comments. Both must accept the app's Bearer
  sign-in. A mature post opens covered in the apps unless the member turned mature posts on; the website 404s it.
*/
const ID = "33333333-3333-4333-8333-333333333333";
const viewer = { id: "11111111-1111-4111-8111-111111111111" as string | null };
const opened = vi.fn();
const inserted = vi.fn();

vi.mock("@/lib/auth/request-user", () => ({ getRequestUser: async () => (viewer.id ? { id: viewer.id } : null) }));
vi.mock("@/lib/social/home-feed", () => ({
  getFeedItemById: async (...a: unknown[]) => {
    opened(...a);
    return { id: ID };
  },
}));
const userClient = {
  from: (t: string) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === "profiles" ? { is_suspended: false } : { publisher_id: "p1" } }) }) }),
    insert: (row: unknown) => {
      inserted(row);
      return { select: () => ({ single: async () => ({ data: { id: "c1" }, error: null }) }) };
    },
  }),
};
vi.mock("@/lib/supabase/request-client", () => ({ getRequestSupabase: async () => ({ supabase: userClient, user: viewer.id ? { id: viewer.id } : null, via: "bearer" }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { publisher_id: "p1" } }) }) }) }) }) }));
vi.mock("@/lib/rate-limit", () => ({ assistantLimiter: { limit: async () => ({ success: true }) } }));
vi.mock("@/lib/social/engagement", () => ({
  listComments: async (_p: string, _pub: string, v: string | null) => [{ id: "c0", viewer: v }],
  canComment: async () => ({ ok: true }),
  commentKeywordBlocked: async () => false,
  commentSpamReason: () => null,
}));
vi.mock("@/lib/push/mention-push", () => ({ pushCommentMentions: async () => undefined }));
vi.mock("@/lib/push/social-push", () => ({ pushSocialEvent: async () => undefined }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => undefined }));

const feedItem = await import("./feed-item/route");
const comments = await import("./comments/route");
const params = { params: Promise.resolve({ id: ID }) };
const req = (url: string, init: RequestInit = {}, client = "ios") => new Request(url, { ...init, headers: { Authorization: "Bearer t", "X-Client": client, "content-type": "application/json" } });

describe("a post and its comments in the native app", () => {
  beforeEach(() => {
    viewer.id = "11111111-1111-4111-8111-111111111111";
    opened.mockClear();
    inserted.mockClear();
  });

  it("opens the post as the signed-in member; a mature one comes covered to an app", async () => {
    expect((await feedItem.GET(req(`https://x/api/posts/${ID}/feed-item`), params)).status).toBe(200);
    expect(opened).toHaveBeenLastCalledWith(ID, viewer.id, { matureMode: "cover" });
    await feedItem.GET(req(`https://x/api/posts/${ID}/feed-item`, {}, "web"), params);
    expect(opened).toHaveBeenLastCalledWith(ID, viewer.id, { matureMode: "drop" });
  });

  it("lists comments for the member and lets them comment", async () => {
    const list = await (await comments.GET(req(`https://x/api/posts/${ID}/comments`), params)).json();
    expect(list).toMatchObject({ canComment: true, loggedIn: true, comments: [{ viewer: viewer.id }] });
    const res = await comments.POST(req(`https://x/api/posts/${ID}/comments`, { method: "POST", body: JSON.stringify({ body: "Nice one" }) }), params);
    expect(res.status).toBe(200);
    expect(inserted).toHaveBeenCalledWith(expect.objectContaining({ body: "Nice one", author_id: viewer.id }));
  });

  it("signed out can read but not comment", async () => {
    viewer.id = null;
    expect((await (await comments.GET(req(`https://x/api/posts/${ID}/comments`), params)).json()).loggedIn).toBe(false);
    expect((await comments.POST(req(`https://x/api/posts/${ID}/comments`, { method: "POST", body: JSON.stringify({ body: "x" }) }), params)).status).toBe(401);
  });
});
