import { describe, expect, it } from "vitest";

import { stickerArtUrl, stickerStillUrl, stickerTurnSprite } from "./sticker-url";

describe("stickerArtUrl", () => {
  it("serves our stock sticker artwork from the page's own origin (the bare domain only redirects)", () => {
    expect(stickerArtUrl("https://frenzsave.com/stickers/other.svg")).toBe("/stickers/other.svg");
    expect(stickerArtUrl("https://www.frenzsave.com/stickers/3d/crown.webp")).toBe("/stickers/3d/crown.webp");
  });
  it("a gift sent before the 3D artwork (stock flat SVG in its snapshot) shows the 3D sticker", () => {
    expect(stickerArtUrl("https://frenzsave.com/stickers/heart.svg")).toBe("/stickers/3d/heart.webp");
    expect(stickerArtUrl("https://www.frenzsave.com/stickers/crown.svg")).toBe("/stickers/3d/crown.webp");
    expect(stickerArtUrl("/stickers/rose.svg")).toBe("/stickers/3d/rose.webp");
  });
  it("still and animation: a list shows the still, never the loop", () => {
    expect(stickerStillUrl({ imageUrl: "https://www.frenzsave.com/stickers/3d/moon.webp", animationUrl: "https://www.frenzsave.com/stickers/3d/moon-loop.webp" })).toBe("/stickers/3d/moon.webp");
    expect(stickerStillUrl({ imageUrl: null, animationUrl: "https://media.frenzsave.com/a.webp" })).toBe("https://media.frenzsave.com/a.webp");
  });
  it("leaves uploaded artwork and other paths as stored", () => {
    expect(stickerArtUrl("https://media.frenzsave.com/s/abc.webp")).toBe("https://media.frenzsave.com/s/abc.webp");
    expect(stickerArtUrl("https://frenzsave.com/other/heart.svg")).toBe("https://frenzsave.com/other/heart.svg");
    expect(stickerArtUrl(null)).toBeNull();
    expect(stickerArtUrl("")).toBeNull();
  });
});

describe("stickerTurnSprite", () => {
  it("finds the turntable strip beside a 3D sticker still, stored or served", () => {
    expect(stickerTurnSprite("/stickers/3d/heart.webp")).toBe("/stickers/3d/heart-turn.webp");
    expect(stickerTurnSprite("https://www.frenzsave.com/stickers/3d/crown.webp")).toBe("/stickers/3d/crown-turn.webp");
    expect(stickerArtUrl("https://www.frenzsave.com/stickers/3d/crown.webp")).toBe("/stickers/3d/crown.webp");
  });
  it("teeth: other artwork has no strip (it keeps the CSS turn)", () => {
    expect(stickerTurnSprite("/stickers/heart.svg")).toBeNull();
    expect(stickerTurnSprite("https://media.frenzsave.com/stickers/3d/x.webp")).toBeNull();
    expect(stickerTurnSprite(null)).toBeNull();
    expect(stickerTurnSprite("/stickers/3d/heart-loop.webp")).toBeNull();
    expect(stickerTurnSprite("/stickers/3d/heart-turn.webp")).toBeNull();
  });
});
