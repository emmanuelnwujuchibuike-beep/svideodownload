import { beforeEach, describe, expect, it, vi } from "vitest";

const getFeed = vi.fn(async (_opts: unknown) => [] as unknown[]);
const getTrendingTags = vi.fn(async (_n: number) => [{ tag: "fyp", postCount: 3, thumbnailUrl: null, source: "hashtag" }]);
vi.mock("@/lib/social/feed", () => ({ getFeed: (o: unknown) => getFeed(o) }));
vi.mock("@/lib/social/hashtags", () => ({ getTrendingTags: (n: number) => getTrendingTags(n) }));
vi.mock("@/lib/auth/request-user", () => ({ getRequestUser: async () => null }));

import { GET as explore } from "./route";
import { GET as topics } from "./topics/route";

beforeEach(() => {
  getFeed.mockClear();
  getTrendingTags.mockClear();
});

describe("GET /api/explore (Explore 2.0)", () => {
  it("passes kind=video, the week window and the limit to the feed", async () => {
    await explore(new Request("https://x/api/explore?sort=trending&kind=video&window=week&limit=16"));
    expect(getFeed).toHaveBeenCalledWith(expect.objectContaining({ sort: "trending", kind: "video", sinceDays: 7, limit: 16, viewerId: null }));
  });
  it("keeps the old defaults and refuses odd values", async () => {
    await explore(new Request("https://x/api/explore?kind=gif&window=year&limit=9999"));
    expect(getFeed).toHaveBeenCalledWith(expect.objectContaining({ sort: "trending", kind: null, sinceDays: null, limit: 48, category: null }));
    await explore(new Request("https://x/api/explore"));
    expect(getFeed).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 24 }));
  });
});

describe("GET /api/explore/topics", () => {
  it("returns the real trending tags, capped", async () => {
    const res = await topics(new Request("https://x/api/explore/topics?limit=99"));
    expect(getTrendingTags).toHaveBeenCalledWith(16);
    expect(await res.json()).toEqual({ topics: [{ tag: "fyp", postCount: 3, thumbnailUrl: null, source: "hashtag" }] });
  });
});
