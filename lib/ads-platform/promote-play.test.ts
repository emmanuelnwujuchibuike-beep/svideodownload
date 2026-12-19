import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { eligibleForPlacement, type ServingSnapshot } from "./eligibility";
import { promotedCta, promotedStopAt } from "./promote-play";

const video = { post: "p1", play: 30, mediaType: "video" };

describe("a promoted post's video plays its first part as an ad", () => {
  it("a 75 s post stops at 30 s; a 20 s post plays whole", () => {
    expect(promotedStopAt(video, 75)).toBe(30);
    expect(promotedStopAt(video, 20)).toBeNull();
    expect(promotedStopAt(video, 30.1)).toBeNull();
  });
  it("teeth: an ordinary ad, a photo or an unknown length is never cut", () => {
    expect(promotedStopAt({ mediaType: "video" }, 75)).toBeNull();
    expect(promotedStopAt({ ...video, mediaType: "image" }, 75)).toBeNull();
    expect(promotedStopAt({ ...video, play: null }, 75)).toBeNull();
    expect(promotedStopAt(video, Number.NaN)).toBeNull();
  });
  it("the words say the post opens", () => {
    expect(promotedCta(video)).toBe("Watch full video");
    expect(promotedCta({ post: "p1", mediaType: "image" })).toBe("View post");
    expect(promotedCta({ mediaType: "video" })).toBeNull();
  });
  it("the player helpers import nothing (they ride in the ad player's bundle)", () => {
    expect(readFileSync("lib/ads-platform/promote-play.ts", "utf8")).not.toMatch(/^import /m);
  });
  it("the website's players use them", () => {
    const creative = readFileSync("features/ads-platform/serve/self-ad-creative.tsx", "utf8");
    expect(creative).toContain("promotedStopAt(ad, v.duration)");
    expect(creative).toContain("{cta} ›");
    expect(readFileSync("features/ads-platform/serve/ad-detail-sheet.tsx", "utf8")).toContain("promotedStopAt(ad,");
  });
});

describe("the serving pool carries the post and its seconds", () => {
  const snap = (cr: Record<string, unknown>): ServingSnapshot =>
    ({
      settings: { ads_enabled: true, default_slot_count: 10 },
      formats: [{ code: "FV", enabled: true, media_types: ["video", "image"], max_duration_seconds: 30, rotation_seconds: null, slot_count: 10, no_repeat: false, min_gap_seconds: 0, width: null, height: null }],
      placements: [{ code: "feed", enabled: true, format_code: "FV", page_scope: ["all_pages"] }],
      campaigns: [{
        id: "c1", placement_code: "feed", status: "active", payment_verified: true, advertiser_status: "active", advertiser_name: "Ada",
        start_at: "2026-01-01T00:00:00Z", end_at: "2099-01-01T00:00:00Z", target_pages: [], slot_number: 1,
        creatives: [{ id: "cr1", format_code: "FV", media_type: "video", media_url: "https://cdn.test/v.mp4", thumbnail_url: null, destination_url: "https://frenzsave.com/p/p1", headline: null, description: null, duration_seconds: 30, width: null, height: null, file_size_bytes: null, status: "active", validation_status: "valid", url_validation_status: "valid", ...cr }],
      }],
    }) as unknown as ServingSnapshot;
  it("a promoted creative's ad names the post and the seconds", () => {
    const [ad] = eligibleForPlacement(snap({ post_id: "p1", play_seconds: 30 }), "feed", 0);
    expect(ad).toMatchObject({ post: "p1", play: 30 });
  });
  it("teeth: an uploaded ad carries neither", () => {
    const [ad] = eligibleForPlacement(snap({}), "feed", 0);
    expect(ad).toBeDefined();
    expect(ad!.post).toBeUndefined();
    expect("play" in ad!).toBe(false);
  });
});
