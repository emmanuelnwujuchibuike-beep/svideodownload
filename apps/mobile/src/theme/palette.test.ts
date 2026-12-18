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

  it("follows the registry (no copied values): the light silver ground in light, the dark ground in dark; cards white", () => {
    const ground = FRENZ_TOKENS.find((t) => t.name === "frenz-app-ground");
    const card = FRENZ_TOKENS.find((t) => t.name === "frenz-card");
    expect(colorsFor("light").background).toBe(hslFromChannels(ground!.light));
    expect(colorsFor("dark").background).toBe(hslFromChannels(ground!.dark));
    expect(colorsFor("light").chatGround).toBe(colorsFor("light").background);
    expect(colorsFor("light").surface).toBe(hslFromChannels(card!.light));
    expect(colorsFor("light").gradient).toHaveLength(3);
  });

  it("the ground is a very light silver (owner 2026-12-18, was lilac): almost white, no purple cast", () => {
    const [h, s, l] = colorsFor("light").background.match(/[\d.]+/g)!.map(Number);
    // a cool neutral grey: low saturation, not in the violet range
    expect(h! < 250 || h! > 290).toBe(true);
    expect(s).toBeLessThanOrEqual(20);
    expect(l).toBeGreaterThanOrEqual(97);
    expect(l).toBeLessThan(100);
  });

  it("the cover tint is soft and has no white streak", () => {
    const tint = colorsFor("light").bandTint;
    for (const c of tint) {
      const alpha = Number(/,\s*([\d.]+)\)$/.exec(c)?.[1]);
      expect(alpha, c).toBeGreaterThan(0);
      expect(alpha, c).toBeLessThanOrEqual(0.15);
    }
  });

  it("buttons and sent bubbles are solid violet (no blue gradient)", () => {
    const c = colorsFor("light");
    expect(c.gradientButton[0]).toBe(c.accent);
    expect(c.gradientButton[1]).toBe(c.accent);
    expect(c.bubbleMine[0]).toBe(c.bubbleMine[1]);
  });

  it("uses the website radius (0.875rem → 14 px)", () => {
    expect(baseRadius()).toBe(14);
  });
});
