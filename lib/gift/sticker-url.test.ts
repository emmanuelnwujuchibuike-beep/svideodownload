import { describe, expect, it } from "vitest";

import { stickerArtUrl } from "./sticker-url";

describe("stickerArtUrl", () => {
  it("serves our stock sticker artwork from the page's own origin (the bare domain only redirects)", () => {
    expect(stickerArtUrl("https://frenzsave.com/stickers/heart.svg")).toBe("/stickers/heart.svg");
    expect(stickerArtUrl("https://www.frenzsave.com/stickers/crown.svg")).toBe("/stickers/crown.svg");
  });
  it("leaves uploaded artwork and other paths as stored", () => {
    expect(stickerArtUrl("https://media.frenzsave.com/s/abc.webp")).toBe("https://media.frenzsave.com/s/abc.webp");
    expect(stickerArtUrl("https://frenzsave.com/other/heart.svg")).toBe("https://frenzsave.com/other/heart.svg");
    expect(stickerArtUrl(null)).toBeNull();
    expect(stickerArtUrl("")).toBeNull();
  });
});
