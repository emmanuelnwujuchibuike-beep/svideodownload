import { describe, expect, it } from "vitest";

import { coverKey, DARK_LUMA, frameArgs, isBlack, lumaArgs } from "./cover-repair";

describe("black cover repair rules", () => {
  it("black is below the line; an unknown brightness is never called black", () => {
    expect(isBlack(0)).toBe(true);
    expect(isBlack(DARK_LUMA - 1)).toBe(true);
    expect(isBlack(DARK_LUMA)).toBe(false);
    expect(isBlack(40)).toBe(false); // a night scene stays as it is
    expect(isBlack(null)).toBe(false);
  });
  it("ffmpeg gets the address as one argument and nothing else from outside", () => {
    const url = "https://media.frenzsave.com/u/videos/a b.mp4";
    expect(lumaArgs(url).filter((a) => a === url)).toHaveLength(1);
    expect(frameArgs(url, 2.5)).toContain("2.5");
    expect(frameArgs(url, 1).join(" ")).not.toMatch(/;|&&|\|/);
  });
  it("the new cover sits in the owner's folder, a new name every time", () => {
    expect(coverKey("u1/videos/x.mp4", "abcdef0123", 5)).toBe("u1/images/5-cover-abcdef01.jpg");
    expect(coverKey("post-media/u2/videos/x.mp4", "p", 6)).toBe("u2/images/6-cover-p.jpg");
  });
});
