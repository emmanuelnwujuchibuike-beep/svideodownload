import type { AiShowcaseSlide } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { heroSlide } from "./hero-slide";

const img = { sm: "s.jpg", lg: "l.jpg", width: 800, height: 1000 };
const slide = (id: string, target: string, media = true): AiShowcaseSlide => ({
  id, chip: "Frenz AI", title: "Make", highlight: "anything", description: "", target, image: media ? img : null, video: null, alt: "",
});

describe("heroSlide", () => {
  const slides = [slide("lip", "lip-sync"), slide("t2v", "text-to-video"), slide("i2v", "image-to-video")];
  it("picks the slide about this page's tool", () => {
    expect(heroSlide(slides, false)?.id).toBe("t2v");
    expect(heroSlide(slides, true)?.id).toBe("i2v");
  });
  it("falls back to the other video tool, then the first", () => {
    expect(heroSlide([slide("lip", "lip-sync"), slide("i2v", "image-to-video")], false)?.id).toBe("i2v");
    expect(heroSlide([slide("lip", "lip-sync")], false)?.id).toBe("lip");
  });
  it("skips slides with no picture or video, and answers null when none is left", () => {
    expect(heroSlide([slide("bare", "text-to-video", false), slide("lip", "lip-sync")], false)?.id).toBe("lip");
    expect(heroSlide([slide("bare", "text-to-video", false)], false)).toBeNull();
  });
});

describe("the AI video page", () => {
  it("leads with the admin's showcase card, not the plain line", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const page = readFileSync(resolve(__dirname, "../../app/ai-video.tsx"), "utf8");
    expect(page).toMatch(/<ShowcaseHero photoMode=\{photoMode\}/);
    // owner 2026-12-19: no standing "free" line — a gift only while the server says one is left
    expect(page).not.toMatch(/IOS_FREE_LINE|complimentary video: 3 seconds/);
    expect(page).toMatch(/videoFreeAvailable\(quote \?\? freeProbe\) \? <FreeGift kind="video" \/> : null/);
  });
});
