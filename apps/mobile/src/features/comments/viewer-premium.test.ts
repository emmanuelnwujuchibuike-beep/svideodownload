/**
 * Owner 2026-12-19: the Explore viewer with a comment bar under a whole (uncropped) video and a full rail; the
 * featured video playing by itself; landing on your comment after posting; saving Frenz posts from Scan & Rewatch.
 * Each check runs on the real source and on a bad fixture, so it can fail.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { PostComment } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { groupHas, likedNext } from "./comment-state";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

export const watchProblems = (src: string): string[] => {
  const out: string[] = [];
  if (!/const stage = height - COMMENT_BAR - bottomInset/.test(src) || !/testID="watch-stage" style=\{\{ height: stage/.test(src)) out.push("video not above the bar");
  if (!/<CommentBar[\s\S]{0,400}onComments=/.test(src)) out.push("no comment bar");
  for (const l of ["Like", "Comments", "Save", "Share"]) if (!new RegExp(`label="${l}"`).test(src)) out.push(`no ${l}`);
  // one gift button only: the comment bar's (owner 2026-12-19: "remove gift button from the explore engagement tray")
  if (/<RailButton[^>]*label="Gift"/.test(src)) out.push("second gift button on the rail");
  if (!/<CommentBar[\s\S]{0,500}onGift=\{canGift/.test(src)) out.push("no gift on the comment bar");
  if (!/accessibilityLabel=\{`Follow /.test(src)) out.push("no follow");
  if (!/<GiftSheet/.test(src)) out.push("no gift sheet");
  return out;
};

describe("the Explore viewer", () => {
  it("video above a comment bar, never cropped behind it, with the full rail", () => {
    expect(watchProblems(read("app/watch.tsx"))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(watchProblems('<RailButton label="Like" /><RailButton icon="gift-outline" label="Gift" />')).toEqual(["video not above the bar", "no comment bar", "no Comments", "no Save", "no Share", "second gift button on the rail", "no gift on the comment bar", "no follow", "no gift sheet"]);
  });
  it("the featured video plays by itself, silent, and only while Explore is on screen", () => {
    const parts = read("features/explore/DiscoverParts.tsx");
    expect(parts).toMatch(/player\.muted = true/);
    // plays while Explore is focused; once it isn't, pauses unless the watch page took the player over
    expect(parts).toMatch(/if \(focused\) return previewOn\(player, true\);/);
    expect(parts).toMatch(/if \(holders\(uri\) <= 1\) previewOn\(player, false\);/);
    expect(parts).toMatch(/const playsItself = !!v\.mediaUrl && !v\.covered/);
    expect(parts).toMatch(/\{playsItself \? <FeaturedPreview key=\{v\.mediaUrl!\} uri=/);
  });
});

const c = (id: string, replies: string[] = []): PostComment =>
  ({ id, body: "", sticker: null, imageUrl: null, likesCount: 0, viewerLiked: false, pinned: false, createdAt: "", author: null, canDelete: false, replies: replies.map((r) => c(r)) }) as PostComment;

describe("after posting a comment you land on it", () => {
  it("the group holding your comment or reply is found", () => {
    expect(groupHas(c("a"), "a")).toBe(true);
    expect(groupHas(c("a", ["r1"]), "r1")).toBe(true);
    expect(groupHas(c("a", ["r1"]), "b")).toBe(false);
    expect(groupHas(c("a"), null)).toBe(false);
  });
  it("the box lets go of the keyboard, and both lists scroll to the new comment", () => {
    const parts = read("features/comments/CommentParts.tsx");
    expect(parts).toMatch(/const landed = \(\) => \{[\s\S]{0,200}input\.current\?\.blur\(\);\s*Keyboard\.dismiss\(\);/);
    expect(parts).toMatch(/await onSend\(body, extras\);\s*landed\(\);/);
    for (const f of ["features/comments/CommentsSheet.tsx", "app/post/[id].tsx"]) {
      const src = read(f);
      expect(src).toMatch(/const r = await getApi\(\)\.addComment\(/);
      expect(src).toMatch(/setPosted\(r\.id\)/);
      expect(src).toMatch(/if \(groupHas\(c, posted\)\) scroll\.current\?\.scrollTo\(/);
    }
  });
  it("a comment's like moves at once and never below zero", () => {
    expect(likedNext({ likesCount: 2, viewerLiked: false })).toEqual({ likesCount: 3, viewerLiked: true });
    expect(likedNext({ likesCount: 0, viewerLiked: true })).toEqual({ likesCount: 0, viewerLiked: false });
  });
  it("comment likes reach the app (Bearer), and the route is registered", () => {
    const route = read("../../../app/api/comments/[id]/like/route.ts");
    expect(route).toMatch(/getRequestSupabase\(request\)/);
    expect(route).not.toMatch(/createClient\(\)/);
    expect(read("../../../lib/platform/api-registry.ts")).toMatch(/method: "POST", path: "\/api\/comments\/\[id\]\/like"/);
  });
});

describe("Scan & Rewatch saves Frenz posts", () => {
  it("a post link opens the post and Save keeps it in Saved", () => {
    const src = read("app/scan-rewatch.tsx");
    expect(src).toMatch(/if \(r\.kind === "frenz-post"\)[\s\S]{0,120}openFrenzPost\(r\.postId\)/);
    expect(src).toMatch(/\.postItem\(postId\)/);
    expect(src).toMatch(/await getApi\(\)\.save\(post\.id, on\)/);
    expect(read("features/scan-rewatch/link-check.ts")).not.toMatch(/Saving Frenz posts here is coming soon/);
  });
});
