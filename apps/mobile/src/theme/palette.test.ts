import { describe, expect, it, vi } from "vitest";

import { FRENZ_TOKENS } from "@frenzsave/design-tokens";

import { baseRadius, colorsFor, hslaFromChannels, hslFromChannels } from "./palette";

// vi.mock is hoisted above the imports by vitest.
vi.mock("react-native", () => ({ Platform: { OS: "ios", select: (o: Record<string, unknown>) => o.ios ?? o.default } }));

describe("native palette from the website's token registry", () => {
  it("converts HSL channels to React Native colour strings", () => {
    expect(hslFromChannels("231 99% 62%")).toBe("hsl(231, 99%, 62%)");
    expect(hslaFromChannels("0 0% 100%", 0.5)).toBe("hsla(0, 0%, 100%, 0.5)");
  });

  it("fails loudly on a malformed token instead of rendering a wrong colour", () => {
    expect(() => hslFromChannels("#3D5AFE")).toThrow(/Malformed/);
    expect(() => hslFromChannels("231 99 62%")).toThrow(/Malformed/);
  });

  it("follows the registry (no copied values): page white in light, the dark ground in dark", () => {
    const page = FRENZ_TOKENS.find((t) => t.name === "frenz-page");
    expect(colorsFor("light").background).toBe(hslFromChannels(page!.light));
    expect(colorsFor("dark").background).toBe(hslFromChannels(page!.dark));
    expect(colorsFor("light").gradient).toHaveLength(3);
  });

  it("uses the website radius (0.875rem → 14 px)", () => {
    expect(baseRadius()).toBe(14);
  });
});
