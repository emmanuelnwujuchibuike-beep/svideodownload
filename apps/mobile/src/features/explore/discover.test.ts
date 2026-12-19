import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { ExplorePost, FeedItem } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { appendUnique, CATEGORIES, durationLabel, fromExplorePost, fromFeedItem, topicLabel, topicTarget, videosOf } from "./discover";

const post = (id: string, kind: ExplorePost["mediaKind"] = "video", extra: Partial<ExplorePost> = {}): ExplorePost => ({ id, mediaKind: kind, thumbnailUrl: null, mediaUrl: null, likesCount: 0, ...extra });

describe("Explore 2.0 rules", () => {
  it("has the five categories, For You first, Following for members only", () => {
    expect(CATEGORIES.map((c) => c.key)).toEqual(["for_you", "videos", "people", "popular", "following"]);
    expect(CATEGORIES.find((c) => c.key === "following")?.signedInOnly).toBe(true);
  });
  it("keeps videos only, and never invents a count the server didn't send", () => {
    const v = videosOf([post("a"), post("b", "image"), post("c", "video", { viewsCount: 1200, publisher: { id: "u", handle: "amy", displayName: "Amy", avatarUrl: null } })]);
    expect(v.map((x) => x.id)).toEqual(["a", "c"]);
    expect(v[0]!.viewsCount).toBeNull();
    expect(v[0]!.durationSec).toBeNull();
    expect(v[1]!.viewsCount).toBe(1200);
    expect(v[1]!.publisher?.handle).toBe("amy");
    expect(fromExplorePost(post("x")).publisher).toBeNull();
  });
  it("feed items keep their real length and views", () => {
    const f = { id: "f", title: "t", thumbnailUrl: null, mediaUrl: null, viewsCount: 9, durationSec: 65, createdAt: "", publisher: { handle: "bo", displayName: "", avatarUrl: null, isVerified: true } } as unknown as FeedItem;
    expect(fromFeedItem(f)).toMatchObject({ viewsCount: 9, durationSec: 65, publisher: { handle: "bo", displayName: "bo", isVerified: true } });
  });
  it("pages never repeat a video, nor one a section above already shows", () => {
    const a = videosOf([post("1"), post("2")]);
    const out = appendUnique(a, videosOf([post("2"), post("3"), post("4"), post("3")]), new Set(["4"]));
    expect(out.map((v) => v.id)).toEqual(["1", "2", "3"]);
  });
  it("labels a length, and shows none when unknown", () => {
    expect(durationLabel(65)).toBe("1:05");
    expect(durationLabel(3723)).toBe("1:02:03");
    expect(durationLabel(null)).toBeNull();
    expect(durationLabel(0)).toBeNull();
  });
  it("a category topic filters Explore; a hashtag searches its videos", () => {
    expect(topicTarget({ tag: "Comedy", source: "category" })).toEqual({ kind: "category", value: "comedy" });
    expect(topicTarget({ tag: "#fyp", source: "hashtag" })).toEqual({ kind: "hashtag", value: "fyp" });
    expect(topicLabel({ tag: "fyp", source: "hashtag" })).toBe("#fyp");
    expect(topicLabel({ tag: "music", source: "category" })).toBe("Music");
  });
});

/** a screen that writes a number next to "views", "posts" or "followers" itself instead of using the server's count */
export const fabricatedCounts = (src: string) => [...src.matchAll(/["'`>]\s*\d[\d.,]*\s*[KkMm]?\s+(views|posts|followers|likes)\b/g)].map((m) => m[0]);

describe("Explore shows only real figures", () => {
  it.each(["app/(tabs)/explore.tsx", "features/explore/DiscoverParts.tsx", "app/explore-topic.tsx"])("%s has no hardcoded counts", (f) => {
    expect(fabricatedCounts(readFileSync(resolve(__dirname, "../..", f), "utf8"))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(fabricatedCounts('<AppText>12K views</AppText>')).toHaveLength(1);
    expect(fabricatedCounts("label={`${compactCount(v.viewsCount)} views`}")).toHaveLength(0);
  });
  // Owner 2026-12-19: "This bold view in explore should auto play after landing" — the featured video alone plays by
  // itself (silent); the grid cards never do (the no-heat rule: no decoding nobody asked for).
  it("only the featured video plays by itself; no grid card ever does", () => {
    const parts = readFileSync(resolve(__dirname, "DiscoverParts.tsx"), "utf8");
    const tab = readFileSync(resolve(__dirname, "../../app/(tabs)/explore.tsx"), "utf8");
    expect(tab).not.toMatch(/useVideoPlayer|VideoView/);
    // one player in all of Explore: the featured preview's, taken from the watch page's pool (never a second, cold
    // player for the same file — owner 2026-12-19: "Tapping on the top #1 on Frenz ... delays to play the video")
    expect(parts).not.toMatch(/useVideoPlayer\(/);
    const preview = parts.slice(parts.indexOf("function FeaturedPreview"), parts.indexOf("export const FeaturedVideo"));
    expect(preview).toMatch(/warmPlayer\(uri\)/);
    expect(preview).toMatch(/holdPlayer\(uri\)/);
    expect(preview).toMatch(/holders\(uri\) <= 1/); // never pauses a player the watch page took over
    const rest = parts.replace(preview, "");
    expect(rest).not.toMatch(/<VideoView/);
  });
});
