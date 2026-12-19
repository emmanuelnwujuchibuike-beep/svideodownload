import { beforeEach, describe, expect, it, vi } from "vitest";

/* Another member's profile in the app must follow the website's privacy rules: these cases fail if a blocked or
   missing account is shown, or if a private account's bio, website or posts leak to someone who can't see them. */

let profile: Record<string, unknown> | null = null;
let miss: "blocked" | "unavailable" | "missing" = "missing";
const listed: unknown[] = [];

vi.mock("server-only", () => ({}));
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => ({ id: "viewer" }) }));
let badge = "everyone";
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => "pro" }));
vi.mock("@/lib/social/profile", () => ({ getPrivacySettings: async () => ({ plan_badge_visibility: badge }), getPublicProfile: async () => profile, explainProfileMiss: async () => miss, getProfileExtras: async () => ({ status: "Building", mood: "Happy", accent: null }) }));
vi.mock("@/lib/social/profile-platform", () => ({ getProfileIdentity: async () => ({ type: "creator" }), getProfileDetails: async () => ({ headline: "Film maker" }) }));
vi.mock("@/lib/profile/location-server", () => ({ visibleLocation: async () => "Lagos, Nigeria" }));
let rep: unknown = { score: 400, rank: { key: "contributor", name: "Contributor", from: "#06b6d4", to: "#22d3ee" } };
vi.mock("@/lib/social/app-reputation", () => ({ appReputation: async () => rep }));
vi.mock("@/lib/social/friends", () => ({ friendshipState: async () => "none", mutualFriendsCount: async () => 2 }));
vi.mock("@/lib/profile/hub-data", () => ({ publishedPostsCount: async () => 3, creatorTotals: async () => ({ likes: 40 }) }));
let sub: unknown = null;
vi.mock("@/lib/sub/profile", () => ({ subTabFor: async () => sub }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ eq: async () => ({ count: 1 }) }) }) }) }),
}));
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
  it("the plan seal follows the member's own badge setting (everyone by default; followers / friends / only me)", async () => {
    profile = { ...base };
    badge = "everyone";
    expect((await call()).body.data).toMatchObject({ plan: "pro" });
    badge = "followers"; // the viewer doesn't follow
    expect((await call()).body.data).toMatchObject({ plan: "free" });
    profile = { ...base, isFollowing: true };
    expect((await call()).body.data).toMatchObject({ plan: "pro" });
    badge = "nobody";
    expect((await call()).body.data).toMatchObject({ plan: "free" });
    profile = { ...base, isOwner: true };
    expect((await call()).body.data).toMatchObject({ plan: "pro" });
    badge = "everyone";
  });
  it("a public profile: bio, website and the viewer's visible posts", async () => {
    profile = { ...base };
    const r = await call();
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ bio: "hello", website: "https://ada.dev", postsCount: 3, friendship: "none" });
    expect((r.body.data!.posts as unknown[]).length).toBe(1);
    // no X-Client here: the website rule (mature posts left out); the apps get them covered
    expect(listed[0]).toEqual(["u1", "viewer", 24, "drop"]);
    // the website's visitor hero: Likes, Follows you, mutual friends
    expect(r.body.data).toMatchObject({ likesCount: 40, followsYou: true, mutualFriends: 2, exclusive: null });
  });
  it("the visitor hero lines and reputation; a member who hides their rank sends none", async () => {
    profile = { ...base };
    const r = await call();
    expect(r.body.data).toMatchObject({ typeLabel: "Creator", headline: "Film maker", mood: "Happy", status: "Building", location: "Lagos, Nigeria", reputation: { rank: { name: "Contributor" } } });
    rep = null;
    expect((await call()).body.data!.reputation).toBeNull();
    rep = { score: 1, rank: { key: "origin", name: "Origin", from: "#64748b", to: "#94a3b8" } };
  });
  it("a private profile sends no hero lines or reputation", async () => {
    profile = { ...base, restricted: true };
    const r = await call();
    expect(r.body.data).toMatchObject({ typeLabel: null, headline: null, mood: null, status: null, location: null, reputation: null });
  });
  it("the Exclusive card: Android gets the price, the iPhone app never does", async () => {
    profile = { ...base };
    sub = { creatorName: "Ada", signedIn: true, settings: null, bounds: { minPriceCents: 100, maxPriceCents: 9000, purchaseFeePercent: 10, withdrawalFeePercent: 5 }, quote: { priceCents: 500, feeCents: 50, totalCents: 550, feePercent: 10, periodDays: 30, options: [] } };
    const at = (client: string) => GET(new Request("https://frenz.test/api/v1/app/people/ada", { headers: { "x-client": client } }), { params: Promise.resolve({ handle: "ada" }) }).then((r) => r.json() as Promise<{ data: { exclusive: { sellable: boolean; quote: unknown } } }>);
    expect((await at("android")).data.exclusive).toMatchObject({ sellable: true, quote: { totalCents: 550 } });
    expect((await at("ios")).data.exclusive).toMatchObject({ sellable: false, quote: null });
    sub = null;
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
