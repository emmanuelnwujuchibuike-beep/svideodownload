import type { FeedItem } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { mediaPlan, mergePage, replaceItem, toggled } from "./feed-state";

function item(over: Partial<FeedItem> = {}): FeedItem {
  return {
    id: "p1",
    title: "A post",
    description: null,
    platform: "frenzsave",
    mediaKind: "image",
    thumbnailUrl: "https://media.example/t.jpg",
    sourceUrl: "",
    mediaUrl: "https://media.example/m.jpg",
    category: null,
    durationSec: null,
    viewsCount: 0,
    likesCount: 4,
    commentsCount: 0,
    sharesCount: 0,
    savesCount: 0,
    downloadsCount: 0,
    createdAt: "2026-12-17T10:00:00Z",
    publisher: { id: "u", handle: "chris", displayName: "Chris", avatarUrl: null, isVerified: false, plan: "free" },
    viewerLiked: false,
    viewerSaved: false,
    isFollowing: false,
    isOwner: false,
    ...over,
  };
}

describe("feed state", () => {
  it("merges pages without showing a post twice", () => {
    const a = [item({ id: "1" }), item({ id: "2" })];
    const b = [item({ id: "2" }), item({ id: "3" })];
    expect(mergePage(a, b).map((i) => i.id)).toEqual(["1", "2", "3"]);
  });

  it("toggles a like by exactly one, and back", () => {
    const on = toggled(item(), "like");
    expect(on).toMatchObject({ viewerLiked: true, likesCount: 5 });
    expect(toggled(on, "like")).toMatchObject({ viewerLiked: false, likesCount: 4 });
  });

  it("never shows a negative count", () => {
    expect(toggled(item({ viewerSaved: true, savesCount: 0 }), "save").savesCount).toBe(0);
  });

  it("replaces only the matching post", () => {
    const list = [item({ id: "1" }), item({ id: "2" })];
    const next = replaceItem(list, item({ id: "2", likesCount: 99 }));
    expect(next.map((i) => i.likesCount)).toEqual([4, 99]);
  });

  it("plans media: MP4 first, Stream HLS only with a customer code, poster otherwise", () => {
    expect(mediaPlan(item(), null)).toMatchObject({ kind: "image", uri: "https://media.example/m.jpg" });
    const v = item({ mediaKind: "video", mediaUrl: null, streamUid: "abc", mediaWidth: 1080, mediaHeight: 1920 });
    expect(mediaPlan(v, "xyz")).toMatchObject({ kind: "video", uri: "https://customer-xyz.cloudflarestream.com/abc/manifest/video.m3u8", aspect: 0.8 });
    expect(mediaPlan(v, null)).toMatchObject({ kind: "image", uri: "https://media.example/t.jpg" });
    expect(mediaPlan(item({ mediaKind: "audio", thumbnailUrl: null }), null)).toEqual({ kind: "none" });
  });

  it("keeps wide media within 1.91:1", () => {
    expect(mediaPlan(item({ mediaWidth: 4000, mediaHeight: 1000 }), null)).toMatchObject({ aspect: 1.91 });
  });
});
