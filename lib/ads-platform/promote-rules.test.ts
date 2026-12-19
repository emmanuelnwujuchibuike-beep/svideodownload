import { describe, expect, it } from "vitest";

import { parseCatalog } from "./offer";
import { everywherePlacements, playSeconds, promoteHeadline, promoteProblem, splitTarget, type PromotablePost } from "./promote-rules";

const me = "u1";
const post = (over: Partial<PromotablePost> = {}): PromotablePost => ({
  publisher_id: me, platform: "frenz", status: "published", visibility: "public", audience: "public",
  media_kind: "video", media_url: "https://cdn.example.com/v.mp4", is_nsfw: false, nsfw_locked: false, archived_at: null, scheduled_at: null, ...over,
});

describe("which posts can be promoted", () => {
  it("your own public upload with a photo or video", () => {
    expect(promoteProblem(post(), me)).toBeNull();
    expect(promoteProblem(post({ media_kind: "image" }), me)).toBeNull();
  });
  it("never someone else's post, or a video saved from another site", () => {
    expect(promoteProblem(post({ publisher_id: "u2" }), me)).toBe("not_yours");
    expect(promoteProblem(post({ platform: "tiktok" }), me)).toBe("not_your_upload");
  });
  it("only published, public, not mature, with media", () => {
    expect(promoteProblem(post({ status: "under_review" }), me)).toBe("not_published");
    expect(promoteProblem(post({ archived_at: "2026-12-01T00:00:00Z" }), me)).toBe("not_published");
    expect(promoteProblem(post({ scheduled_at: "2099-01-01T00:00:00Z" }), me)).toBe("not_published");
    expect(promoteProblem(post({ visibility: "followers" }), me)).toBe("not_public");
    expect(promoteProblem(post({ audience: "subscribers" }), me)).toBe("not_public");
    expect(promoteProblem(post({ is_nsfw: true }), me)).toBe("mature");
    expect(promoteProblem(post({ media_kind: "text", media_url: null }), me)).toBe("no_media");
    expect(promoteProblem(post({ media_url: "http://insecure/v.mp4" }), me)).toBe("no_media");
  });
});

describe("Everywhere", () => {
  const cat = parseCatalog({
    v: 1,
    settings: { ads_enabled: true, applications_open: true, multi_placement_enabled: true, max_placements_per_application: 5, display_currency: "USD", default_slot_count: 10 },
    formats: [
      { code: "CONTENT_BANNER", name: "Content", media_types: ["image", "video"], max_duration_seconds: 30, max_file_bytes: 1 },
      { code: "INTERSTITIAL", name: "Full", media_types: ["image", "video"], max_duration_seconds: 30, max_file_bytes: 1 },
      { code: "REWARD_VIDEO", name: "Reward", media_types: ["video"], max_duration_seconds: 30, max_file_bytes: 1 },
      { code: "APPS_STUDIO", name: "Studio", media_types: ["image", "link"], max_duration_seconds: null, max_file_bytes: 1 },
      { code: "TOP_BANNER", name: "Top", media_types: ["image"], max_duration_seconds: null, max_file_bytes: 1 },
    ],
    placements: [
      { code: "feed_banner", name: "Feed", format_code: "CONTENT_BANNER", page_scope: [] },
      { code: "reels_banner", name: "Reels", format_code: "CONTENT_BANNER", page_scope: [] },
      { code: "stories_card", name: "Stories", format_code: "INTERSTITIAL", page_scope: [] },
      { code: "ai_video_save_reward", name: "AI reward", format_code: "REWARD_VIDEO", page_scope: [] },
      { code: "studio_page", name: "Studio", format_code: "APPS_STUDIO", page_scope: [] },
      { code: "renamed_studio", name: "Studio 2", format_code: "APPS_STUDIO", page_scope: [] },
      { code: "global_top_banner", name: "Top", format_code: "TOP_BANNER", page_scope: [] },
      { code: "download_completed_interstitial", name: "Bundled", format_code: "INTERSTITIAL", page_scope: [] },
    ],
    durations: [],
    prices: [],
    promotions: [],
  })!;
  it("a video goes to every placement that shows video — never the Studio, the top strip or a bundled slot", () => {
    expect(everywherePlacements(cat, "video").map((p) => p.code)).toEqual(["feed_banner", "reels_banner", "stories_card", "ai_video_save_reward"]);
  });
  it("a photo skips the video-only placements", () => {
    expect(everywherePlacements(cat, "image").map((p) => p.code)).toEqual(["feed_banner", "reels_banner", "stories_card"]);
  });
  it("a long video plays its first part; a short one all of it", () => {
    expect(playSeconds(95, 30)).toBe(30);
    expect(playSeconds(12.2, 30)).toBe(13);
    expect(playSeconds(null, 30)).toBe(30);
    expect(playSeconds(null, null)).toBeNull();
  });
  it("splits a views target the way the database checks it: the smallest id takes the remainder", () => {
    const m = splitTarget(["c3", "c1", "c2"], 10_000);
    expect([m.get("c1"), m.get("c2"), m.get("c3")]).toEqual([3334, 3333, 3333]);
    expect([...m.values()].reduce((a, b) => a + b, 0)).toBe(10_000);
  });
  it("the caption becomes the headline, cut on a word", () => {
    expect(promoteHeadline("  Just a   quick vid  ", 40)).toBe("Just a quick vid");
    expect(promoteHeadline("Hiiiii, just a quick vid of me taking care of my plants", 30)).toBe("Hiiiii, just a quick vid of…");
  });
});
