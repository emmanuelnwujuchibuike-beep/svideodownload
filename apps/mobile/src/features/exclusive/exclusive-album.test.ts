import { describe, expect, it } from "vitest";

import { ALBUM_SLACK_MS, albumFresh, slideAt, wantsAlbum } from "./exclusive-album";

describe("wantsAlbum", () => {
  it("slides a post with several items", () => {
    expect(wantsAlbum({ items: 3 })).toBe(true);
  });
  it("keeps a single item, or an 18+ post not yet confirmed, as one picture", () => {
    expect(wantsAlbum({ items: 1 })).toBe(false);
    expect(wantsAlbum({ items: 4, ageLocked: true })).toBe(false);
  });
});

describe("albumFresh", () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  it("keeps links with time left", () => {
    expect(albumFresh({ expiresAt: new Date(now + 5 * 60_000).toISOString() }, now)).toBe(true);
  });
  it("drops links about to lapse, lapsed, unreadable or missing", () => {
    expect(albumFresh({ expiresAt: new Date(now + ALBUM_SLACK_MS - 1).toISOString() }, now)).toBe(false);
    expect(albumFresh({ expiresAt: new Date(now - 1).toISOString() }, now)).toBe(false);
    expect(albumFresh({ expiresAt: "soon" }, now)).toBe(false);
    expect(albumFresh(undefined, now)).toBe(false);
  });
});

describe("slideAt", () => {
  it("rounds to the nearest slide, inside the album", () => {
    expect(slideAt(390, 390, 3)).toBe(1);
    expect(slideAt(600, 390, 3)).toBe(2);
    expect(slideAt(5000, 390, 3)).toBe(2);
    expect(slideAt(-40, 390, 3)).toBe(0);
    expect(slideAt(100, 0, 3)).toBe(0);
  });
});
