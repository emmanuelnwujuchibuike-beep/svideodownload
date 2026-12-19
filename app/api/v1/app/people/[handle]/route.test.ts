import { beforeEach, describe, expect, it, vi } from "vitest";

/* Another member's profile in the app must follow the website's privacy rules: these cases fail if a blocked or
   missing account is shown, or if a private account's bio, website or posts leak to someone who can't see them. */

let profile: Record<string, unknown> | null = null;
let miss: "blocked" | "unavailable" | "missing" = "missing";
const listed: unknown[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => ({ id: "viewer" }) }));
vi.mock("@/lib/social/profile", () => ({ getPublicProfile: async () => profile, explainProfileMiss: async () => miss }));
vi.mock("@/lib/social/friends", () => ({ friendshipState: async () => "none" }));
vi.mock("@/lib/profile/hub-data", () => ({ publishedPostsCount: async () => 3 }));
vi.mock("@/lib/social/posts", () => ({
  listUserPosts: async (...a: unknown[]) => (listed.push(a), [{ id: "p1", mediaKind: "video", thumbnailUrl: "t", mediaUrl: "m", albumCount: 1, likesCount: 2 }]),
}));

const { GET } = await import("./route");
const call = async () => {
  const res = await GET(new Request("https://frenz.test/api/v1/app/people/ada"), { params: Promise.resolve({ handle: "ada" }) });
  return { status: res.status, body: (await res.json()) as { ok: boolean; data?: Record<string, unknown>; error?: { details?: unknown } } };
};

const base = { id: "u1", handle: "ada", displayName: "Ada", avatarUrl: null, bannerUrl: null, isVerified: false, bio: "hello", website: "https://ada.dev", followersCount: 5, followingCount: 2, restricted: false, viewerHasBlocked: false, isOwner: false, isFollowing: false };

describe("GET /api/v1/app/people/[handle]", () => {
  beforeEach(() => {
    listed.length = 0;
  });
  it("a public profile: bio, website and the viewer's visible posts", async () => {
    profile = { ...base };
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ bio: "hello", website: "https://ada.dev", postsCount: 3, friendship: "none" });
    expect((r.body.data!.posts as unknown[]).length).toBe(1);
    // no X-Client here: the website rule (mature posts left out); the apps get them covered
    expect(listed[0]).toEqual(["u1", "viewer", 24, "drop"]);
  });
  it("a private profile the viewer can't see: the card only — no bio, website, count or posts, and posts are never read", async () => {
    profile = { ...base, restricted: true };
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ bio: null, website: null, postsCount: null, posts: [], restricted: true });
    expect(listed).toHaveLength(0);
  });
  it("someone the viewer blocked: no posts", async () => {
    profile = { ...base, viewerHasBlocked: true };
    expect((await call()).body.data).toMatchObject({ posts: [], bio: null });
  });
  it("blocked, suspended or missing: 404 with the website's reason", async () => {
    profile = null;
    miss = "blocked";
    const r = await call();
    expect(r.status).toBe(404);
    expect(r.body.ok).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain("hello");
  });
});
