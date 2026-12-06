import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";

import { indexableIds, mediaOf, stillOf, tileStill, type IndexingRow, type ProfileFlagsRow } from "./data";
import { handleFromSegment } from "./site";

const r = (host: string, p: string, search = "") => routeSubsites(SUBSITES, { host, path: p, search, proto: "https:" });

describe("me.frenzsave.com — Frenz Social's public showcase; the app never moves (owner, 2026-12-05)", () => {
  it("🔴 the social app on frenzsave.com is NEVER redirected — members and the installed app stay in the app", () => {
    for (const p of ["/feed", "/explore", "/friends", "/messages", "/profile", "/create/story", "/chris", "/u/chris"]) {
      expect(r("frenzsave.com", p), p).toEqual({ kind: "pass" });
    }
  });

  it("serves its overview, Explore and /@handle pages; anything else on the host goes to the main site", () => {
    expect(r("me.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/social-site" });
    expect(r("me.frenzsave.com", "/explore")).toEqual({ kind: "rewrite", to: "/social-site/explore" });
    expect(r("me.frenzsave.com", "/@chris_1")).toEqual({ kind: "rewrite", to: "/social-site/@chris_1" });
    expect(r("me.frenzsave.com", "/sitemap.xml")).toEqual({ kind: "rewrite", to: "/social-site/sitemap.xml" });
    // teeth: a bare handle, a capital or a nested path is not a creator page here
    expect(r("me.frenzsave.com", "/chris")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/chris" });
    expect(r("me.frenzsave.com", "/@Chris")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/@Chris" });
    expect(r("me.frenzsave.com", "/feed")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/feed" });
    // the internal folder is never a public address on the main host
    expect(r("frenzsave.com", "/social-site/explore")).toEqual({ kind: "redirect", to: "https://me.frenzsave.com/explore" });
  });

  it("reads the handle from the segment, raw or encoded, in the app's own handle format only", () => {
    expect(handleFromSegment("@chris_1")).toBe("chris_1");
    expect(handleFromSegment("%40chris_1")).toBe("chris_1");
    for (const bad of ["chris", "@ab", "@Chris", "@a-b", "@" + "x".repeat(21), "%E0%A4%A"]) expect(handleFromSegment(bad), bad).toBeNull();
  });
});

describe("🔴 only members who are public AND allow search engines appear (owner chose 'Include public content')", () => {
  const p = (id: string, over: Partial<ProfileFlagsRow> = {}): ProfileFlagsRow => ({ id, handle: id, visibility: "public", is_suspended: false, is_hidden: false, ...over });

  it("a public account with indexing on — or no settings row, the app's default — appears", () => {
    expect([...indexableIds([p("a"), p("b")], [{ user_id: "a", allow_indexing: true }])]).toEqual(["a", "b"]);
  });

  it("teeth: indexing off, private, followers-only, suspended, admin-hidden or no handle never appear", () => {
    const privacy: IndexingRow[] = [{ user_id: "off", allow_indexing: false }];
    const ids = indexableIds(
      [p("off"), p("private", { visibility: "private" }), p("followers", { visibility: "followers" }), p("suspended", { is_suspended: true }), p("hidden", { is_hidden: true }), p("nohandle", { handle: null }), p("ok")],
      privacy,
    );
    expect([...ids]).toEqual(["ok"]);
  });

  it("every post keeps a cover like Download History: its own, the photo itself, or a video's first frame (owner 2026-12-05)", () => {
    expect(stillOf({ thumbnailUrl: "/api/media/t.jpg", mediaUrl: null, mediaKind: "video" })).toBe("https://www.frenzsave.com/api/media/t.jpg");
    expect(stillOf({ thumbnailUrl: null, mediaUrl: "https://cdn.x/p.jpg", mediaKind: "image" })).toBe("https://cdn.x/p.jpg");
    // a heavy original is kept, never dropped (that left grey tiles — the owner's report)
    expect(stillOf({ thumbnailUrl: "https://media.frenzsave.com/u/images/big.jpg", mediaUrl: null, mediaKind: "image" })).toBe("https://media.frenzsave.com/u/images/big.jpg");
    // a video with no cover: no still, so the tile draws the video's own first frame
    expect(stillOf({ thumbnailUrl: null, mediaUrl: "https://cdn.x/v.mp4", mediaKind: "video" })).toBeNull();
    const cards = readFileSync("features/social-site/cards.tsx", "utf8");
    expect(cards).toContain("src={`${p.media}#t=0.1`} preload=\"metadata\"");
    // what a tap opens: the video file or the full photo
    expect(mediaOf({ mediaUrl: "/m/v.mp4", mediaKind: "video" })).toBe("https://www.frenzsave.com/m/v.mp4");
    expect(mediaOf({ mediaUrl: "https://x/l", mediaKind: "link" })).toBeNull();
  });

  it("covers are tile-sized where it is free: a Supabase object through its renderer, anything else as it is", () => {
    const sb = "https://x.supabase.co/storage/v1/object/public/media/a/b.jpg";
    expect(tileStill(sb)).toBe("https://x.supabase.co/storage/v1/render/image/public/media/a/b.jpg?width=360&resize=contain&quality=70");
    expect(tileStill("https://media.frenzsave.com/u/images/p.jpg")).toBe("https://media.frenzsave.com/u/images/p.jpg");
    expect(tileStill(sb.replace(".jpg", ".gif"))).toBe(sb.replace(".jpg", ".gif"));
  });

  it("a tap opens the post in place and plays it, like Download History — back closes it, never leaves the page", async () => {
    const { PLAYER_SCRIPT } = await import("@/features/social-site/player-script");
    expect(readFileSync("features/social-site/document.ts", "utf8")).toContain("script: PLAYER_SCRIPT");
    for (const s of ['closest("a[data-media]")', "e.preventDefault()", "history.pushState", '"popstate"', ".play()", "Open in Frenz"]) expect(PLAYER_SCRIPT, s).toContain(s);
    // teeth: a modifier-click keeps the plain link (open in a new tab)
    expect(PLAYER_SCRIPT).toMatch(/e\.metaKey \|\| e\.ctrlKey/);
    expect(new Function(PLAYER_SCRIPT)).toBeTypeOf("function");
  });

  it("every read on the site goes through the rule, and the FAQ names the real privacy switch", () => {
    const data = readFileSync("lib/social-site/data.ts", "utf8");
    // each exported reader calls readIndexable before returning members
    for (const fn of ["getSocialShowcase", "getCreatorPage", "listCreatorHandles"]) {
      const body = data.slice(data.indexOf(`export async function ${fn}`));
      expect(body.slice(0, body.indexOf("\n}\n")), fn).toContain("readIndexable(");
    }
    expect(readFileSync("features/social/privacy-editor.tsx", "utf8")).toContain('title="Search engine indexing"');
    expect(readFileSync("app/social-site/view.tsx", "utf8")).toContain("Search engine indexing");
  });
});
