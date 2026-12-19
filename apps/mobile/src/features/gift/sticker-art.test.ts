import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { stickerStill, stickerStrip, stripSteps, TURN_FRAMES } from "./sticker-art";

/* Owner 2026-12-18: "Gifts are not showing the animation." */
const BASE = "https://www.frenzsave.com";
const SRC = resolve(__dirname, "../..");

describe("sticker artwork in the app", () => {
  it("a stock flat SVG (old gifts) shows its 3D still from www — never the SVG or the bare domain", () => {
    expect(stickerStill("https://frenzsave.com/stickers/heart.svg", BASE)).toBe(`${BASE}/stickers/3d/heart.webp`);
    expect(stickerStill("/stickers/rose.svg", BASE)).toBe(`${BASE}/stickers/3d/rose.webp`);
    expect(stickerStill("https://frenzsave.com/stickers/3d/crown.webp", BASE)).toBe(`${BASE}/stickers/3d/crown.webp`);
    expect(stickerStill("https://frenzsave.com/stickers/unknown.svg", BASE)).toBeNull();
  });
  it("leaves an uploaded https artwork as stored, and refuses anything else", () => {
    expect(stickerStill("https://cdn.example.com/s/1.webp", BASE)).toBe("https://cdn.example.com/s/1.webp");
    expect(stickerStill("javascript:alert(1)", BASE)).toBeNull();
    expect(stickerStill(null, BASE)).toBeNull();
  });
  it("finds the turntable strip beside a 3D still, and none for anything else", () => {
    expect(stickerStrip("https://www.frenzsave.com/stickers/3d/heart.webp", BASE)).toBe(`${BASE}/stickers/3d/heart-turn.webp`);
    expect(stickerStrip("https://frenzsave.com/stickers/heart.svg", BASE)).toBe(`${BASE}/stickers/3d/heart-turn.webp`);
    expect(stickerStrip("https://www.frenzsave.com/stickers/3d/heart-loop.webp", BASE)).toBeNull();
    expect(stickerStrip("https://cdn.example.com/s/1.webp", BASE)).toBeNull();
  });
  it("matches the website's frame count and the strips that really exist", () => {
    expect(readFileSync(resolve(SRC, "../../../lib/gift/sticker-url.ts"), "utf8")).toMatch(new RegExp(`STICKER_TURN_FRAMES = ${TURN_FRAMES};`));
    for (const slug of ["heart", "crown", "rocket"]) expect(() => readFileSync(resolve(SRC, `../../../public/stickers/3d/${slug}-turn.webp`))).not.toThrow();
  });
  it("steps frame by frame (no sliding between frames) and ends on the still", () => {
    const { inputRange, outputRange } = stripSteps(100);
    expect(inputRange.length).toBe(outputRange.length);
    expect(inputRange).toEqual([...inputRange].sort((a, b) => a - b));
    expect(outputRange.slice(0, 4)).toEqual([-0, -0, -100, -100]);
    expect(outputRange.at(-2)).toBe(-(TURN_FRAMES - 1) * 100);
    expect(outputRange.at(-1)).toBe(0);
  });
  it("every place that shows a gift uses the moving Sticker, not a bare image", () => {
    for (const f of ["app/chat/[id].tsx", "features/gift/GiftSheet.tsx", "app/wallet.tsx"]) {
      const src = readFileSync(resolve(SRC, f), "utf8");
      expect(src, f).toMatch(/<Sticker /);
      expect(src, f).not.toMatch(/<Image source=\{\{ uri: (?:content|s|chosen|g\.sticker)\.imageUrl/);
    }
    expect(readFileSync(resolve(SRC, "features/gift/GiftSheet.tsx"), "utf8")).toMatch(/<Sticker key=\{chosen\.id\}[^>]*loop/);
  });
  it("🔴 gifts in comments move too, with the gift badge (owner 2026-12-18)", () => {
    const post = readFileSync(resolve(SRC, "features/comments/CommentParts.tsx"), "utf8"); // the comment row the post page and the Reels sheet share
    expect(post).toMatch(/\{c\.gift \? <CommentGift gift=\{c\.gift\} \/> : null\}/);
    const card = readFileSync(resolve(SRC, "features/gift/CommentGift.tsx"), "utf8");
    expect(card).toMatch(/<Sticker url=\{gift\.imageUrl \?\? gift\.animationUrl\}/);
    expect(card).toMatch(/Gift\{count > 1/);
    // the server sends it on every comment (lib/social/engagement.ts), and the SDK type carries it
    expect(readFileSync(resolve(SRC, "../../../lib/social/engagement.ts"), "utf8")).toMatch(/gift: r\.sticker \? \(gifts\.get\(r\.sticker\) \?\? null\) : null/);
    expect(readFileSync(resolve(SRC, "../../../lib/sdk/types.ts"), "utf8")).toMatch(/gift\?: CommentGiftCard \| null;/);
  });
});

describe("bundled stock stickers (owner 2026-12-19: light iOS-style 3D, not the Blender renders)", () => {
  it("every way a stock sticker is stored maps to its bundled art; uploads and unknowns don't", async () => {
    const { stockSlug } = await import("./sticker-art");
    expect(stockSlug("https://frenzsave.com/stickers/heart.svg")).toBe("heart");
    expect(stockSlug("https://www.frenzsave.com/stickers/3d/crown.webp")).toBe("crown");
    expect(stockSlug("/stickers/3d/rose-turn.webp")).toBe("rose");
    expect(stockSlug("https://frenzsave.com/stickers/unknown.svg")).toBeNull();
    expect(stockSlug("https://cdn.example.com/stickers/3d/heart.webp")).toBeNull();
    expect(stockSlug(null)).toBeNull();
  });
  it("every stock slug has a bundled picture and a require in Sticker.tsx (a missing file fails here)", async () => {
    const { STOCK_SLUGS } = await import("./sticker-art");
    const { existsSync } = await import("node:fs");
    const sticker = readFileSync(resolve(SRC, "features/gift/Sticker.tsx"), "utf8");
    expect(STOCK_SLUGS.length).toBe(12);
    for (const slug of STOCK_SLUGS) {
      expect(existsSync(resolve(SRC, `../assets/stickers/${slug}.png`)), slug).toBe(true);
      expect(sticker).toContain(`${slug}: require("../../../assets/stickers/${slug}.png")`);
    }
  });
});
