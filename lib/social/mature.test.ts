import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/age/server", () => ({ isAdult: async () => true }));
vi.mock("./home-preferences", () => ({ getHomePreferences: async () => ({ sensitiveContent: false }) }));

import { applyMature, coverItem, matureModeFor } from "./mature";

/* Owner 2026-12-19: "when mature post is off, content showing nakedness should not display, it should show a total
   covered with eye icon that leads to setting". */
const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const card = (id: string, owner: string): { id: string; owner: string; title: string; description: string | null; thumbnailUrl: string | null; mediaUrl: string | null; sourceUrl: string; streamUid: string | null; mediaItems?: unknown; commentPreview?: unknown; repostBadge?: { avatars: (string | null)[]; handles: string[]; count: number; caption?: string | null }; mature?: true; covered?: true } => ({
  id,
  owner,
  title: `caption ${id}`,
  description: "words",
  thumbnailUrl: `https://cdn/${id}.jpg`,
  mediaUrl: `https://cdn/${id}.mp4`,
  sourceUrl: `https://cdn/${id}.mp4`,
  streamUid: "uid",
  mediaItems: [{ url: "https://cdn/a.jpg" }],
  commentPreview: { body: "nice" },
  repostBadge: { avatars: [], handles: ["x"], count: 1, caption: "look" },
});

describe("a covered card carries nothing to show", () => {
  it("no picture, video, link, album, caption, comment or repost caption", () => {
    const c = coverItem(card("p1", "ann"));
    expect(c).toMatchObject({ id: "p1", title: "", description: null, thumbnailUrl: null, mediaUrl: null, sourceUrl: "", streamUid: null, mature: true, covered: true });
    expect(c.mediaItems).toBeUndefined();
    expect(c.commentPreview).toBeUndefined();
    expect(c.repostBadge?.caption).toBeNull();
    expect(JSON.stringify(c)).not.toMatch(/cdn\//);
  });
});

describe("who sees a mature post", () => {
  const items = [card("a", "ann"), card("m", "ann"), card("mine", "me")];
  const mature = new Set(["m", "mine"]);
  const ownerId = (i: { owner: string }) => i.owner;

  it("off, in the apps: covered in place; your own stays visible", () => {
    const out = applyMature(items, mature, { seesMature: false, mode: "cover", viewerId: "me", ownerId });
    expect(out.map((i) => i.id)).toEqual(["a", "m", "mine"]);
    expect(out[1]).toMatchObject({ covered: true, mediaUrl: null });
    expect(out[2]).toMatchObject({ mature: true, mediaUrl: "https://cdn/mine.mp4" });
    expect(out[2]!.covered).toBeUndefined();
  });
  it("off, on the website: left out", () => {
    expect(applyMature(items, mature, { seesMature: false, mode: "drop", viewerId: "me", ownerId }).map((i) => i.id)).toEqual(["a", "mine"]);
  });
  it("signed out: never shown", () => {
    const out = applyMature(items, mature, { seesMature: false, mode: "cover", viewerId: null, ownerId });
    expect(out.filter((i) => !i.covered).map((i) => i.id)).toEqual(["a"]);
  });
  it("on (an adult who turned it on): shown, labelled mature", () => {
    const out = applyMature(items, mature, { seesMature: true, mode: "cover", viewerId: "me", ownerId });
    expect(out[1]).toMatchObject({ mature: true, mediaUrl: "https://cdn/m.mp4" });
    expect(out.some((i) => i.covered)).toBe(false);
  });
  it("the apps cover, the website drops", () => {
    expect(matureModeFor(new Request("https://x", { headers: { "x-client": "ios" } }))).toBe("cover");
    expect(matureModeFor(new Request("https://x", { headers: { "x-client": "android" } }))).toBe("cover");
    expect(matureModeFor(new Request("https://x"))).toBe("drop");
  });
});

describe("every surface that sends posts applies the rule", () => {
  it("feed, single post, explore, search, profiles, saved", () => {
    expect(src("lib/social/home-feed.ts")).toMatch(/items: applyMature\(items, matureIds/);
    expect(src("lib/social/home-feed.ts")).toMatch(/matureView === "cover" \? coverItem\(item\)/);
    expect(src("lib/social/feed.ts")).toMatch(/return applyMature\(out, matureIds/);
    expect(src("lib/social/search.ts")).toMatch(/return applyMature\(cards, matureIds/);
    expect(src("lib/social/posts.ts")).toMatch(/return matureCards\(rows, cards, viewerId, matureMode\);/);
    for (const r of ["app/api/v1/app/feed/route.ts", "app/api/posts/[id]/feed-item/route.ts", "app/api/explore/route.ts", "app/api/search/route.ts", "app/api/v1/app/profile/route.ts", "app/api/v1/app/people/[handle]/route.ts"]) {
      expect(src(r), r).toMatch(/matureModeFor\(request\)/);
    }
    // nothing still silently drops every mature post for the apps
    expect(src("lib/social/home-feed.ts")).not.toMatch(/safeOnly/);
  });
  it("a page with a covered card is never shared at the edge", () => {
    expect(src("app/api/v1/app/feed/route.ts")).toMatch(/res\.headers\.set\("Vary", "X-Client"\);/);
    expect(src("app/api/v1/app/feed/route.ts")).toMatch(/page\.items\.some\(\(i\) => i\.covered\) \? noStore\(res\)/);
  });
  it("turning mature posts on needs the 18+ check", () => {
    expect(src("app/api/home-preferences/route.ts")).toMatch(/parsed\.data\.sensitiveContent === true && !current\.sensitiveContent && !\(await isAdult\(user\.id\)\)/);
  });
});

describe("marking a post mature", () => {
  it("the creator ticks it when posting; it never goes to stories", () => {
    expect(src("lib/compose/rules.ts")).toMatch(/mature: z\.boolean\(\),/);
    expect(src("lib/compose/server.ts")).toMatch(/is_nsfw: f\.mature \?\? false,/);
    expect(src("lib/compose/server.ts")).toMatch(/const wantsStory = !fields\.mature && /);
    expect(src("app/api/stories/route.ts")).toMatch(/is_nsfw: mature,/);
    expect(src("app/api/stories/route.ts")).toMatch(/const wantStory = !mature && /);
  });
  it("an admin marks or unmarks it, and the creator can't undo that", () => {
    expect(src("lib/social/moderation.ts")).toMatch(/update\(\{ is_nsfw: action === "mark_mature", nsfw_locked: true \}\)/);
    expect(src("app/api/posts/[id]/route.ts")).toMatch(/nsfw_locked\) return NextResponse\.json\(\{ error: "Our team set whether this post is mature/);
    const m = src("supabase/migrations/0361_post_mature_lock.sql");
    expect(m).toMatch(/new\.nsfw_locked := old\.nsfw_locked;/);
    expect(m).toMatch(/if old\.nsfw_locked then\s+new\.is_nsfw := old\.is_nsfw;/);
  });
  it("a repost of a mature post stays mature, and never goes to a story or chat", () => {
    const r = src("lib/social/reshare.ts");
    expect(r).toMatch(/is_nsfw: resolved\.mature === true,/);
    expect(r).toMatch(/if \(resolved\.mature && \(destination === "story" \|\| destination === "chat"\)\) return \{ ok: false, reason: "not-allowed" \};/);
  });
});
