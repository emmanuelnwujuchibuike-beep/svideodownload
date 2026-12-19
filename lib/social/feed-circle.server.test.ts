import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeDb, type FakeDb } from "@/lib/testing/fake-supabase";

/* Owner 2026-12-19: Explore's discovery lists show "people outside their following friend and all, new people". */
let db: FakeDb;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client() }));
vi.mock("@/lib/cache", () => ({ getCached: (_k: string, _t: number, f: () => unknown) => f() }));
vi.mock("@/lib/social/mature", () => ({ viewerSeesMature: async () => false, applyMature: (x: unknown) => x }));
vi.mock("./friend-ids", () => ({ friendIdSet: async (id: string | null) => new Set(id === ME ? [FRIEND] : []) }));
vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://sb.test");
vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test");

const ME = "me";
const FRIEND = "friend";
const FOLLOWED = "followed";
const NEW = "newperson";
const FOLLOWER = "follower";
const { getFeed } = await import("./feed");

const post = (id: string, publisher_id: string, hot: number) => ({ id, publisher_id, title: id, platform: "upload", media_kind: "video", thumbnail_url: null, media_url: "https://m/v.mp4", category: null, views_count: 0, likes_count: 0, comments_count: 0, created_at: "2026-12-01T00:00:00Z", is_nsfw: false, status: "published", visibility: "public", hot_score: hot });
const profile = (id: string) => ({ id, handle: id, display_name: id, avatar_url: null, is_suspended: false, is_hidden: false, trust_score: 100 });

beforeEach(() => {
  db = fakeDb({
    posts: [post("p-me", ME, 9), post("p-friend", FRIEND, 8), post("p-followed", FOLLOWED, 7), post("p-new", NEW, 6), post("p-follower", FOLLOWER, 5)],
    profiles: [profile(ME), profile(FRIEND), profile(FOLLOWED), profile(NEW), profile(FOLLOWER)],
    privacy_settings: [],
    blocks: [],
    follows: [{ follower_id: ME, following_id: FOLLOWED }, { follower_id: FOLLOWER, following_id: ME }],
  });
});

describe("Explore's discovery: new people only", () => {
  it("circle=new leaves out you, people you follow, your followers and friends", async () => {
    const posts = await getFeed({ sort: "trending", viewerId: ME, circle: "new" });
    expect(posts.map((p) => p.id)).toEqual(["p-new"]);
  });
  it("without it (and signed out) everyone is there — the check has teeth", async () => {
    expect((await getFeed({ sort: "trending", viewerId: ME })).map((p) => p.id)).toEqual(["p-me", "p-friend", "p-followed", "p-new", "p-follower"]);
    expect((await getFeed({ sort: "trending", viewerId: null, circle: "new" })).map((p) => p.id)).toHaveLength(5);
  });
});
