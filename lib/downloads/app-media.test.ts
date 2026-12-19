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
  it("marks a link's separate items with their own posters, and never sends a photo's file address as its cover", () => {
    const p = toAppPreview(
      meta({
        formats: [
          { formatId: "s1", kind: "video", label: "Story 1", ext: "mp4", filesize: null, isSeparateItem: true, thumbnail: "https://p/1.jpg", directUrl: "https://cdn.secret/1" },
          { formatId: "s2", kind: "image", label: "Story 2", ext: "jpg", filesize: null, isSeparateItem: true, directUrl: "https://cdn.secret/2" },
          { formatId: "720", kind: "video", label: "720p", ext: "mp4", filesize: 1 },
        ] as VideoMetadata["formats"],
      }),
    );
    expect(p.formats.map((f) => [f.formatId, f.separate, f.thumbnail])).toEqual([
      ["s1", true, "https://p/1.jpg"],
      ["s2", true, null],
      ["720", false, null],
    ]);
    expect(JSON.stringify(p)).not.toContain("cdn.secret");
  });
});
