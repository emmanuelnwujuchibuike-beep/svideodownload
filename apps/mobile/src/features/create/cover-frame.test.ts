import { describe, expect, it } from "vitest";

import { COVER_TIMES_MS, coverTimes, pickCover } from "./cover-frame";

describe("coverTimes", () => {
  it("takes every early time when the length is unknown", () => {
    expect(coverTimes(null)).toEqual([...COVER_TIMES_MS]);
  });
  it("keeps only times inside the clip", () => {
    expect(coverTimes(2000)).toEqual([500, 1500]);
  });
  it("falls back to the start for a very short clip", () => {
    expect(coverTimes(300)).toEqual([0]);
  });
});

describe("pickCover", () => {
  it("skips a black opening frame for the first lit one", () => {
    // a fade-in: 4 kB black, 6 kB nearly black, then the picture
    const frames = [{ t: 500, bytes: 4_000 }, { t: 1500, bytes: 6_000 }, { t: 3000, bytes: 90_000 }, { t: 5000, bytes: 120_000 }];
    expect(pickCover(frames)?.t).toBe(3000);
  });
  it("keeps the earliest frame when the video starts lit", () => {
    const frames = [{ t: 500, bytes: 80_000 }, { t: 1500, bytes: 110_000 }];
    expect(pickCover(frames)?.t).toBe(500);
  });
  it("answers null with no frames", () => {
    expect(pickCover([])).toBeNull();
  });
});
