import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { POST_REACTIONS, type FeedItem } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { albumOf, captionParts, repostLine, withEmotion, withFollow, without, withRepost } from "./feed-state";

/* Owner 2026-12-18: "the feed page still lacks a lot" — the website card's parts, in the app. */
const ROOT = resolve(__dirname, "../../../../..");
const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

function item(over: Partial<FeedItem> = {}): FeedItem {
  return {
    id: "p1", title: "A post", description: null, platform: "frenzsave", mediaKind: "image", thumbnailUrl: null, sourceUrl: "", mediaUrl: "https://m/1.jpg", category: null, durationSec: null,
    viewsCount: 0, likesCount: 4, commentsCount: 0, sharesCount: 0, savesCount: 0, downloadsCount: 0, createdAt: "2026-12-17T10:00:00Z",
    publisher: { id: "u", handle: "chris", displayName: "Chris", avatarUrl: null, isVerified: false, plan: "free" },
    viewerLiked: false, viewerSaved: false, isFollowing: false, isOwner: false, ...over,
  };
}

describe("Wow, repost, follow, hide, mute", () => {
  it("a flavour on a fresh like counts once; changing the flavour never counts again", () => {
    const a = withEmotion(item(), "fire");
    expect([a.viewerLiked, a.viewerReactionEmotion, a.likesCount]).toEqual([true, "fire", 5]);
    expect(withEmotion(a, "love").likesCount).toBe(5);
  });
  it("the flavours are the website's, in its order", () => {
    const web = readFileSync(resolve(ROOT, "features/social/reaction-glyphs.tsx"), "utf8");
    const ids = [...web.matchAll(/\{ id: "(\w+)", glyph:/g)].map((m) => m[1]);
    expect(POST_REACTIONS.map((r) => r.id)).toEqual(ids);
    // and the server accepts exactly these
    const react = readFileSync(resolve(ROOT, "app/api/posts/[id]/react/route.ts"), "utf8");
    for (const id of ids) expect(react).toContain(`"${id}"`);
  });
  it("a repost moves the count by one, never below zero, and repeating it changes nothing", () => {
    const on = withRepost(item({ repostsCount: 2 }), true);
    expect([on.viewerReposted, on.repostsCount]).toEqual([true, 3]);
    expect(withRepost(on, true)).toBe(on);
    expect(withRepost(item({ viewerReposted: true, repostsCount: 0 }), false).repostsCount).toBe(0);
  });
  it("following shows on every post by that creator; mute drops all of theirs, hide drops one", () => {
    const list = [item({ id: "a" }), item({ id: "b", publisher: { ...item().publisher, id: "v" } }), item({ id: "c" })];
    expect(withFollow(list, "u", true).map((i) => i.isFollowing)).toEqual([true, false, true]);
    expect(without(list, { publisherId: "u" }).map((i) => i.id)).toEqual(["b"]);
    expect(without(list, { postId: "a" }).map((i) => i.id)).toEqual(["b", "c"]);
  });
});

describe("what the card shows", () => {
  it("an album only with two or more slides", () => {
    const s = { url: "https://m/1.jpg", kind: "image" as const, thumbnailUrl: null, width: null, height: null };
    expect(albumOf(item({ mediaItems: [s] }))).toBeNull();
    expect(albumOf(item({ mediaItems: [s, { ...s, url: "https://m/2.jpg" }] }))?.length).toBe(2);
  });
  it("picks out #tags and @mentions, and leaves emails and trailing dots alone", () => {
    expect(captionParts("Hi @amy.k. see #Lagos2026 now")).toEqual([
      { kind: "text", text: "Hi " },
      { kind: "mention", text: "@amy.k" },
      { kind: "text", text: ". see " },
      { kind: "tag", text: "#Lagos2026" },
      { kind: "text", text: " now" },
    ]);
    expect(captionParts("mail me at a@b.com")).toEqual([{ kind: "text", text: "mail me at a@b.com" }]);
    expect(captionParts("").length).toBe(0);
  });
  it("says who reposted from the server's own names and count", () => {
    expect(repostLine(undefined)).toBeNull();
    expect(repostLine({ avatars: [], handles: ["ann"], count: 1 })).toBe("@ann reposted");
    expect(repostLine({ avatars: [], handles: ["ann", "ben"], count: 2 })).toBe("@ann and @ben reposted");
    expect(repostLine({ avatars: [], handles: ["ann", "ben"], count: 5 })).toBe("@ann and 4 others reposted");
  });
  it("🔴 the home feed wires every action into the card, the menu and the gift sheet", () => {
    const home = read("../../app/(tabs)/index.tsx");
    for (const prop of ["onWow=", "onRepost=", "onFollow=", "onMenu=", "onGift="]) expect(home, prop).toContain(prop);
    expect(home).toMatch(/<PostMenu item=\{menuFor\}/);
    expect(home).toMatch(/postId=\{giftFor\?\.id \?\? null\}/);
    const card = read("./FeedCard.tsx");
    for (const part of ["<RepostLine", "<AlbumMedia", "<Caption", "<CommentPreviewRow", "<ReactionRow", "views={item.viewsCount}"]) expect(card, part).toContain(part);
  });
  it("🔴 an album swipes: it is never inside the card's tap catcher, each slide catches its own taps", () => {
    // Owner 2026-12-18: "I can't slide multiple slide on feed" — a whole-album MediaTap swallowed the horizontal swipe.
    const card = read("./FeedCard.tsx");
    const albumAt = card.indexOf("<AlbumMedia");
    const before = card.slice(0, albumAt);
    // every MediaTap opened before the album is closed before it
    expect(before.split("<MediaTap").length).toBe(before.split("</MediaTap>").length);
    const parts = read("./CardParts.tsx");
    const album = parts.slice(parts.indexOf("export function AlbumMedia"));
    expect(album).toMatch(/horizontal/);
    expect(album).toMatch(/<MediaTap[^>]*onDouble/);
  });
  it("the menu has the website's options, and reports with a reason", () => {
    const menu = read("./PostMenu.tsx");
    for (const label of ['label="Share"', 'label="Copy link"', 'label="Download"', "Mute ${name}", 'label="Hide this post"', 'label="Not interested"', 'label="Report"']) expect(menu, label).toContain(label);
    expect(menu).toMatch(/\.report\("post", item\.id, reason\)/);
  });
  it("a gift from a post lands on the post, not in a chat", () => {
    const sheet = read("../gift/GiftSheet.tsx");
    expect(sheet).toMatch(/postId \? \{ place: \{ kind: "post" as const, id: postId \} \}/);
    expect(readFileSync(resolve(ROOT, "app/api/gift/send/route.ts"), "utf8")).toMatch(/place: z\.object\(\{ kind: z\.enum\(\["post", "sub_post"\]\)/);
  });
  it("muting works with the app's sign-in (Bearer), not only the website cookie", () => {
    const mute = readFileSync(resolve(ROOT, "app/api/mute/[id]/route.ts"), "utf8");
    expect(mute).toMatch(/getRequestUser\(request\)/);
    expect(mute).not.toMatch(/createClient\(\)/);
  });
});

describe("pull down to refresh reshuffles the feed (owner 2026-12-18)", () => {
  it("a new seed on every refresh, the same one for that refresh's next pages", () => {
    const hook = read("./use-feed.ts");
    expect(hook).toMatch(/refresh: \(\) => \{\s*setSeed\(newFeedSeed\(\)\);\s*setForced\([^)]*\);\s*setNonce/);
    expect(hook.match(/\.feed\(\{[^}]*\bseed\b[^}]*\}\)/g)?.length).toBe(2); // first page and every next page
    expect(read("../../app/(tabs)/index.tsx")).toMatch(/usePullRefresh\(feed\.status === "refreshing", \(\) => \{\s*void feed\.refresh\(\);/);
  });
  it("🔴 the app's feed endpoint hands the seed to the same ranking as the website", () => {
    const route = readFileSync(resolve(ROOT, "app/api/v1/app/feed/route.ts"), "utf8");
    expect(route).toMatch(/getHomeFeed\(\{[^}]*\bseed\b[^}]*\}\)/);
    expect(route).toMatch(/replace\(\/\[\^a-zA-Z0-9_-\]\/g, ""\)\.slice\(0, 32\)/);
    expect(readFileSync(resolve(ROOT, "lib/sdk/client.ts"), "utf8")).toMatch(/type: params\.type, seed: params\.seed/);
  });
  it("the seeds differ refresh to refresh", async () => {
    const { newFeedSeed } = await import("./feed-state");
    const seeds = new Set(Array.from({ length: 20 }, () => newFeedSeed()));
    expect(seeds.size).toBeGreaterThan(18);
    for (const sd of seeds) expect(sd).toMatch(/^[a-z0-9]{1,8}$/);
  });
});
