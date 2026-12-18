import { describe, expect, it } from "vitest";

import type { VideoMetadata } from "@/types";

import { toAppPreview } from "./app-media";

const meta = (extra: Partial<VideoMetadata>): VideoMetadata =>
  ({ id: "1", platform: "tiktok", platformName: "TikTok", sourceUrl: "u", title: "Clip", description: null, thumbnail: null, durationSeconds: 9, creator: "Amy", uploadDate: null, viewCount: null, likeCount: null, webpageUrl: "u", formats: [{ formatId: "720", kind: "video", label: "720p", ext: "mp4", filesize: 1, directUrl: "https://cdn.secret/x" }], extractor: "ytdlp", ...extra }) as unknown as VideoMetadata;

describe("toAppPreview", () => {
  it("gives the app the poster's @username and picture for History's viewer", () => {
    const p = toAppPreview(meta({ creatorHandle: "amy", creatorAvatar: "https://p/a.jpg" }));
    expect(p.creatorHandle).toBe("amy");
    expect(p.creatorAvatar).toBe("https://p/a.jpg");
  });
  it("null when the platform gave none, and never a direct CDN address", () => {
    const p = toAppPreview(meta({}));
    expect(p.creatorHandle).toBeNull();
    expect(p.creatorAvatar).toBeNull();
    expect(JSON.stringify(p)).not.toContain("cdn.secret");
  });
});
