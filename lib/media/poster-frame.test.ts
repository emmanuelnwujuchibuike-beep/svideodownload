import { describe, expect, it } from "vitest";

import { DARK_LUMA, isDarkFrame, posterTimes } from "./poster-frame";

function frame(value: number, pixels = 400): Uint8ClampedArray {
  const a = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < a.length; i += 4) {
    a[i] = value;
    a[i + 1] = value;
    a[i + 2] = value;
    a[i + 3] = 255;
  }
  return a;
}

describe("isDarkFrame", () => {
  it("calls a black frame dark", () => {
    expect(isDarkFrame(frame(0))).toBe(true);
    expect(isDarkFrame(frame(DARK_LUMA - 4))).toBe(true);
  });
  it("calls a lit frame not dark", () => {
    expect(isDarkFrame(frame(120))).toBe(false);
  });
  it("calls empty data not dark", () => {
    expect(isDarkFrame(new Uint8ClampedArray(0))).toBe(false);
  });
});

describe("posterTimes", () => {
  it("starts at the old single time and adds later early times", () => {
    expect(posterTimes(30)).toEqual([3, 5]);
    expect(posterTimes(8)).toEqual([0.8, 1.5, 3, 5]);
  });
  it("stays inside a short clip", () => {
    expect(posterTimes(2)).toEqual([0.5, 1.5]);
    expect(posterTimes(0.4)).toEqual([0.2]);
  });
});
