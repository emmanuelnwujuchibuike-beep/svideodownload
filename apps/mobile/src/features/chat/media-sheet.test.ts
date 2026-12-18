import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ChatMediaItem } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { itemName, mergePage, openableLink, tilesFrom } from "./media-sheet-rules";

const item = (over: Partial<ChatMediaItem>): ChatMediaItem => ({
  id: "a",
  messageId: "m",
  createdAt: "2026-12-18T10:00:00Z",
  kind: "image",
  url: "https://cdn.frenzsave.com/u/x/photo.jpg",
  thumbnailUrl: null,
  width: 10,
  height: 10,
  durationMs: null,
  filename: null,
  mimeType: null,
  sizeBytes: null,
  ...over,
});

describe("Media, links & files", () => {
  it("adds a page in order and never doubles a row", () => {
    const merged = mergePage([item({ id: "1" }), item({ id: "2" })], [item({ id: "2" }), item({ id: "3" })]);
    expect(merged.map((i) => i.id)).toEqual(["1", "2", "3"]);
  });

  it("hands the viewer only photos and videos", () => {
    const tiles = tilesFrom([item({ id: "1" }), item({ id: "2", kind: "document" }), item({ id: "3", kind: "video", durationMs: 4000 })]);
    expect(tiles.map((t) => t.kind)).toEqual(["image", "video"]);
    expect(tiles[1]!.durationMs).toBe(4000);
  });

  it("names a file by its own name, then its address", () => {
    expect(itemName(item({ filename: "Notes.pdf" }))).toBe("Notes.pdf");
    expect(itemName(item({ url: "https://cdn.frenzsave.com/a/My%20file.pdf?x=1" }))).toBe("My file.pdf");
    expect(itemName(item({ kind: "audio", url: "https://cdn.frenzsave.com/" }))).toBe("Audio");
  });

  it("opens only web links", () => {
    expect(openableLink({ id: "l", messageId: "m", createdAt: "", url: "https://example.com", host: "example.com" })).toBe(true);
    expect(openableLink({ id: "l", messageId: "m", createdAt: "", url: "javascript:alert(1)", host: "" })).toBe(false);
  });

  it("opens links only through the leave warning, and hides the sheet in Secret Chats", () => {
    const sheet = readFileSync(join(__dirname, "MediaSheet.tsx"), "utf8");
    expect(sheet).toMatch(/openExternal\(item\.url\)/);
    expect(sheet).not.toMatch(/Linking|WebBrowser/);
    const options = readFileSync(join(__dirname, "ChatOptions.tsx"), "utf8");
    expect(options).toMatch(/onMedia && s\.type !== "secret"/);
  });
});

describe("Only admins can send", () => {
  it("holds plain members back in such a group, and no one else", async () => {
    const { canPost } = await import("./options-spec");
    const g = (viewerRole: "owner" | "admin" | "member" | null, onlyAdminsCanSend = true) => ({ type: "group", onlyAdminsCanSend, viewerRole });
    expect(canPost(g("member"))).toBe(false);
    expect(canPost(g("admin"))).toBe(true);
    expect(canPost(g("owner"))).toBe(true);
    expect(canPost(g("member", false))).toBe(true);
    expect(canPost({ type: "direct", onlyAdminsCanSend: true, viewerRole: "member" })).toBe(true);
    expect(canPost(null)).toBe(true);
  });
  it("the room swaps its composer for the note", () => {
    const room = readFileSync(join(__dirname, "../../app/chat/[id].tsx"), "utf8");
    expect(room).toMatch(/!postable \?/);
    expect(room).toMatch(/setPostable\(canPost\(v\)\)/);
  });
});

describe("emoji", () => {
  it("goes where the cursor is, over a selection, or at the end", async () => {
    const { insertAt } = await import("./emoji");
    expect(insertAt("hi there", "👋", { start: 2, end: 2 }, 100)).toEqual({ text: "hi👋 there", cursor: 4 });
    expect(insertAt("hi there", "🔥", { start: 3, end: 8 }, 100)).toEqual({ text: "hi 🔥", cursor: 5 });
    expect(insertAt("hi", "😀", null, 100)).toEqual({ text: "hi😀", cursor: 4 });
  });
  it("never passes the message limit", async () => {
    const { insertAt } = await import("./emoji");
    expect(insertAt("abc", "😀", null, 4)).toBeNull();
  });
  it("lists each emoji once", async () => {
    const { EMOJI_GROUPS } = await import("./emoji");
    const all = EMOJI_GROUPS.flatMap((g) => g.emoji);
    expect(new Set(all).size).toBe(all.length);
  });
});
