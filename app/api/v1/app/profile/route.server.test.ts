import { beforeEach, describe, expect, it, vi } from "vitest";

/* GET /api/v1/app/profile: the signed-in member's own profile, from the same helpers as the website's profile page. */

const session: { user: { id: string; email: string | null; via: "bearer" | "cookie" } | null } = { user: null };
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { handle: "chris" } }) }) }) }) }),
}));
const getPublicProfile = vi.fn(async (_handle: string, _viewer: string | null) => ({
  id: "u1",
  handle: "chris",
  displayName: "Chris",
  bio: "Brain Stormer",
  avatarUrl: null,
  bannerUrl: null,
  website: null,
  visibility: "public",
  isVerified: true,
  followersCount: 2500,
  followingCount: 10,
  createdAt: "2026-06-01T00:00:00Z",
  restricted: false,
  isOwner: true,
  isFollowing: false,
  viewerHasBlocked: false,
}));
vi.mock("@/lib/social/profile", () => ({
  getPublicProfile: (h: string, v: string | null) => getPublicProfile(h, v),
  getProfileExtras: async () => ({ status: "Building Frenz", mood: "Focused", accent: "violet" }),
}));
vi.mock("@/lib/streaks/request", () => ({ streakContext: async () => ({ enabled: true, identity: { kind: "user", userId: "u1", anonId: null } }) }));
vi.mock("@/lib/streaks/engine", () => ({ getStreak: async () => ({ currentStreak: 93 }) }));
vi.mock("@/lib/monetization/plan", () => ({ getUserPlan: async () => "business" }));
vi.mock("@/lib/ai/credits/subscription", () => ({ getActiveAiPlan: async () => "ai_max" }));
vi.mock("@/lib/profile/hub-data", () => ({ publishedPostsCount: async () => 47, creatorTotals: async () => ({ likes: 721000 }) }));
vi.mock("@/lib/profile/location-server", () => ({ visibleLocation: async () => "Lagos, Nigeria" }));
vi.mock("@/lib/profile/profile-types", () => ({ profileType: () => ({ label: "Business" }) }));
vi.mock("@/lib/social/profile-platform", () => ({ getProfileIdentity: async () => ({ type: "business", landingModule: null }) }));
const card = { id: "p1", title: "t", platform: "frenzsave", mediaKind: "image", thumbnailUrl: "https://m/t.jpg", mediaUrl: null, category: null, viewsCount: 0, likesCount: 3, commentsCount: 0, createdAt: "2026-12-01T00:00:00Z" };
vi.mock("@/lib/social/posts", () => ({ listUserPosts: async () => [card], listSavedPosts: async () => [] }));

import { GET } from "./route";

beforeEach(() => {
  session.user = null;
  getPublicProfile.mockClear();
});

describe("GET /api/v1/app/profile", () => {
  it("refuses without a sign-in", async () => {
    const res = await GET(new Request("https://x/api/v1/app/profile"));
    expect(res.status).toBe(401);
  });

  it("returns the Bearer member's own hero, figures and grid", async () => {
    session.user = { id: "u1", email: null, via: "bearer" };
    const res = await GET(new Request("https://x/api/v1/app/profile", { headers: { Authorization: "Bearer t" } }));
    const body = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(body.ok).toBe(true);
    expect(getPublicProfile).toHaveBeenCalledWith("chris", "u1");
    expect(body.data).toMatchObject({
      visibility: "public",
      status: "Building Frenz",
      mood: "Focused",
      accent: "violet",
      streak: 93,
      handle: "chris",
      plan: "business",
      typeLabel: "Business",
      location: "Lagos, Nigeria",
      stats: { posts: 47, followers: 2500, following: 10, likes: 721000 },
      posts: [{ id: "p1", mediaKind: "image", thumbnailUrl: "https://m/t.jpg", albumCount: 1, likesCount: 3 }],
      saved: [],
    });
  });
});
