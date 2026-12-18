import { describe, expect, it } from "vitest";

import { parseCoinAmount } from "./amount";

describe("parseCoinAmount", () => {
  it("reads plain amounts in minor units", () => {
    expect(parseCoinAmount("12")).toBe(1200);
    expect(parseCoinAmount("12.5")).toBe(1250);
    expect(parseCoinAmount("0.07")).toBe(7);
    expect(parseCoinAmount("1,000.10")).toBe(100010);
    expect(parseCoinAmount("3.")).toBe(300);
  });
  it("refuses anything else", () => {
    for (const bad of ["", "0", "0.00", "-1", "1.234", "abc", "1e3", "1.2.3", "9999999999"]) expect(parseCoinAmount(bad)).toBeNull();
  });
});
