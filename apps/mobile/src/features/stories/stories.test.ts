import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { StoryRing } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { ahead, firstUnseen, isSingleEmoji, orderRings, QUICK_REACTIONS, railQueue, repliesOpen, replyName, ringSeen, step, storyAge, viewersCount, viewersLine, withoutStory, withSeen } from "./story-rules";

/* Owner 2026-12-18: a ring after you share a story; tap it to play; the viewer plays instantly and prefetches the next. */
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const story = (id: string, seen = false, kind: "image" | "video" = "image") => ({ id, mediaUrl: `https://m/${id}`, mediaKind: kind, caption: null, createdAt: "2026-12-18T10:00:00Z", thumbnailUrl: null, seen });
const ring = (userId: string, stories: ReturnType<typeof story>[]): StoryRing => ({ userId, handle: userId, displayName: userId, avatarUrl: null, isVerified: false, stories });

const me = ring("me", [story("m1"), story("m2")]);
const ann = ring("ann", [story("a1", true), story("a2", true)]);
const ben = ring("ben", [story("b1", true), story("b2")]);

describe("the rings", () => {
  it("your own ring first once you have a story up; unwatched rings before watched ones", () => {
    const { mine, others } = orderRings([ann, me, ben], "me");
    expect(mine?.userId).toBe("me");
    expect(others.map((r) => r.userId)).toEqual(["ben", "ann"]);
    expect(orderRings([ann, ben], "me").mine).toBeNull();
    expect(railQueue([ann, me, ben], "me").map((r) => r.userId)).toEqual(["me", "ben", "ann"]);
    expect(orderRings([ring("me", [])], "me").mine).toBeNull(); // no story up: no ring, the + opens Create
  });
  it("a ring greys when every story is watched, and opens on the first one you haven't seen", () => {
    expect(ringSeen(ann)).toBe(true);
    expect(ringSeen(ben)).toBe(false);
    expect(firstUnseen(ben)).toBe(1);
    expect(firstUnseen(ann)).toBe(0);
    expect(ringSeen(withSeen([ben], "b2")[0]!)).toBe(true);
  });
  it("steps through stories, then into the next ring, and stops at the ends", () => {
    const q = [me, ben, ann];
    expect(step(q, { ring: 0, item: 0 }, 1)).toEqual({ ring: 0, item: 1 });
    expect(step(q, { ring: 0, item: 1 }, 1)).toEqual({ ring: 1, item: 1 }); // ben opens on his unwatched story
    expect(step(q, { ring: 1, item: 0 }, -1)).toEqual({ ring: 0, item: 1 });
    expect(step(q, { ring: 2, item: 1 }, 1)).toBeNull();
    expect(step(q, { ring: 0, item: 0 }, -1)).toBeNull();
  });
  it("prefetches the next stories, across rings", () => {
    expect(ahead([me, ben, ann], { ring: 0, item: 0 }, 3)).toEqual([{ ring: 0, item: 1 }, { ring: 1, item: 1 }, { ring: 2, item: 0 }]);
    expect(ahead([me], { ring: 0, item: 1 })).toEqual([]);
  });
  it("says how long ago", () => {
    const t = Date.parse("2026-12-18T10:00:00Z");
    expect(storyAge("2026-12-18T10:00:00Z", t + 30_000)).toBe("now");
    expect(storyAge("2026-12-18T10:00:00Z", t + 5 * 60_000)).toBe("5m");
    expect(storyAge("2026-12-18T10:00:00Z", t + 3 * 3_600_000)).toBe("3h");
  });
});

describe("🔴 wiring", () => {
  it("the feed shows the rail; tapping your ring plays it, the + opens Create", () => {
    expect(read("app/(tabs)/index.tsx")).toMatch(/<StoriesRail rings=\{storyRings\}/);
    const rail = read("features/stories/StoriesRail.tsx");
    expect(rail).toMatch(/label="Your story" uri=\{mine\.avatarUrl\}[^\n]*onPress=\{\(\) => openStories\(/);
    expect(rail).toMatch(/badge[^\n]*router\.push\(signedIn \? "\/create" : "\/sign-in"\)/);
  });
  it("the viewer keeps the next videos loaded, prefetches pictures, and records views only when kept", () => {
    const v = read("app/story.tsx");
    expect(v).toMatch(/next\.slice\(0, 2\)/);
    expect(v).toMatch(/Image\.prefetch\(pic\)/);
    expect(v).toMatch(/useVideoPlayer\(\{ uri: item\.mediaUrl, useCaching: true \}/);
    expect(v).toMatch(/r\.recorded && markStorySeen\(item\.id\)/);
    expect(read("app/_layout.tsx")).toMatch(/name="story"/);
  });
  it("posting a story refreshes the rings; sign-out clears them", () => {
    expect(read("features/create/SingleComposer.tsx")).toMatch(/if \(!reel && res\.storyId\) void refreshStoryRings\(\);/);
    expect(read("auth/AuthProvider.tsx")).toMatch(/clearStoryRings\(\);/);
  });
  it("the routes the app calls accept its Bearer token", () => {
    const web = resolve(__dirname, "../../../../..");
    expect(readFileSync(resolve(web, "app/api/stories/route.ts"), "utf8")).toMatch(/getRequestSupabase\(request\)/);
    expect(readFileSync(resolve(web, "app/api/stories/[id]/views/route.ts"), "utf8")).toMatch(/const \{ user \} = await getRequestSupabase\(request\);/);
  });
});

/* Owner 2026-12-19: "Stories and reels lacks a lot, the viewer, the comment sheet at the bottom, the gift and all from the website". */
describe("the viewer's foot, as on the website", () => {
  const web = resolve(__dirname, "../../../../..");
  const viewer = read("app/story.tsx");
  const v = (id: string, displayName: string | null, handle: string | null = null) => ({ id, displayName, handle, avatarUrl: null, viewedAt: "2026-12-18T10:00:00Z", screenshotted: false, reacted: false });

  it("Seen by: real first names and the real total, never a sample", () => {
    expect(viewersLine({ viewers: [], totals: { viewers: 0, reactions: null, reshares: null } })).toBe("No viewers yet");
    expect(viewersLine({ viewers: [v("1", "Ada Obi")], totals: { viewers: 1, reactions: 0, reshares: 0 } })).toBe("Ada");
    expect(viewersLine({ viewers: [v("1", "Ada Obi"), v("2", null, "tunde")], totals: { viewers: 2, reactions: 0, reshares: 0 } })).toBe("Ada and tunde");
    expect(viewersLine({ viewers: [v("1", "Ada"), v("2", "Bo")], totals: { viewers: 3, reactions: 0, reshares: 0 } })).toBe("Ada, Bo and 1 other");
    expect(viewersLine({ viewers: [v("1", "Ada"), v("2", "Bo")], totals: { viewers: 14, reactions: 0, reshares: 0 } })).toBe("Ada, Bo and 12 others");
    expect(viewersCount(1)).toBe("1 viewer");
    expect(viewersCount(2)).toBe("2 viewers");
  });

  it("the story sits above the reply band, whole: never cropped behind it (owner: 'Story viewer is still cropping')", () => {
    const stage = viewer.slice(viewer.indexOf('testID="story-stage"'), viewer.indexOf("{/* left third: back"));
    expect(stage).toMatch(/bottom: insets\.bottom \+ STAGE_FOOT/);
    expect(stage).toMatch(/<StoryVideo /);
    expect(stage).toMatch(/resizeMode="contain"/);
    expect(viewer).not.toMatch(/contentFit="cover"|resizeMode="cover" accessibilityLabel=\{item\.caption/);
    // teeth: the old full-screen cropped picture fails
    expect(/resizeMode="cover" accessibilityLabel=\{item\.caption/.test(`<Image resizeMode="cover" accessibilityLabel={item.caption}`)).toBe(true);
  });

  it("a one-emoji reply is a reaction; words, or two emoji, are not", () => {
    expect(isSingleEmoji("🔥")).toBe(true);
    expect(isSingleEmoji(" ❤️ ")).toBe(true);
    expect(isSingleEmoji("👍🏽")).toBe(true);
    expect(isSingleEmoji("🔥🔥")).toBe(false);
    expect(isSingleEmoji("nice 🔥")).toBe(false);
    expect(isSingleEmoji("")).toBe(false);
  });

  it("replies are on unless the author turned them off; the reply box speaks to a first name", () => {
    expect(repliesOpen({})).toBe(true);
    expect(repliesOpen({ allowReplies: true })).toBe(true);
    expect(repliesOpen({ allowReplies: false })).toBe(false);
    expect(replyName({ displayName: "Ada Obi", handle: "ada" })).toBe("Ada");
    expect(replyName({ displayName: "", handle: "ada" })).toBe("ada");
  });

  it("a deleted story leaves its ring; a ring with nothing left goes", () => {
    const left = withoutStory([me, ann], "m1");
    expect(left.map((r) => r.userId)).toEqual(["me", "ann"]);
    expect(left[0]!.stories.map((s) => s.id)).toEqual(["m2"]);
    expect(withoutStory(withoutStory([me, ann], "m1"), "m2").map((r) => r.userId)).toEqual(["ann"]);
  });

  it("quick reactions are the website's three, with no sparkle glyph", () => {
    expect(QUICK_REACTIONS.map((r) => r.emoji)).toEqual(["😍", "🔥", "😮"]);
    expect(QUICK_REACTIONS.some((r) => /sparkle/.test(r.icon))).toBe(false);
  });

  it("the viewer has the reply bar, gift, heart, reactions, Seen by, options and the author's profile", () => {
    expect(viewer).toMatch(/placeholder=\{`Reply to \$\{name\}…`\}/);
    expect(viewer).toMatch(/\.replyToStory\(toUserId, t, \{ storyId, reaction: single, clientId: randomUUID\(\) \}\)/);
    expect(viewer).toMatch(/<GiftSheet[\s\S]*?storyId=\{item\.id\}/);
    expect(viewer).toMatch(/<SeenByBar /);
    expect(viewer).toMatch(/\.deleteStory\(id\)/);
    expect(viewer).toMatch(/\.setStoryAllowReplies\(item\.id, want\)/);
    expect(viewer).toMatch(/pathname: "\/u\/\[handle\]"/);
    // the story holds still while you type or a sheet is up
    expect(viewer).toMatch(/const paused = held \|\| typing \|\| sheet !== null;/);
    expect(read("features/gift/GiftSheet.tsx")).toMatch(/storyId \? \(await api\.storyGiftConversation\(storyId\)\)\.conversationId/);
  });

  it("every story route the viewer calls takes the app's Bearer token and is registered", () => {
    const routes = ["app/api/stories/reply/route.ts", "app/api/stories/[id]/route.ts", "app/api/stories/[id]/gift-conversation/route.ts"];
    for (const r of routes) {
      const src = readFileSync(resolve(web, r), "utf8");
      expect(src, r).toMatch(/await getRequestSupabase\(request\)/);
      expect(src, r).not.toMatch(/from "@\/lib\/supabase\/server"/);
    }
    const reg = readFileSync(resolve(web, "lib/platform/api-registry.ts"), "utf8");
    for (const [m, p] of [["POST", "/api/stories/reply"], ["DELETE", "/api/stories/[id]"], ["PATCH", "/api/stories/[id]"], ["POST", "/api/stories/[id]/gift-conversation"]]) {
      expect(reg, `${m} ${p}`).toContain(`method: "${m}", path: "${p}"`);
    }
  });
});
