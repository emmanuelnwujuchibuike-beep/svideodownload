import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { TEXT_COVER_MAX_CHARS, textCover } from "./text-cover";

const root = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

describe("a write-up's grid cover", () => {
  it("short words draw big, longer ones smaller", () => {
    expect(textCover("Seems like christmas is more faster than new year")).toMatchObject({ size: "md" });
    expect(textCover("gm ☀️")).toEqual({ text: "gm ☀️", size: "lg", lines: 4 });
    expect(textCover("word ".repeat(30))?.size).toBe("sm");
  });

  it("a long write-up is cut at a word with an ellipsis", () => {
    const c = textCover("lorem ipsum ".repeat(40))!;
    expect(c.text.length).toBeLessThanOrEqual(TEXT_COVER_MAX_CHARS + 1);
    expect(c.text.endsWith("…")).toBe(true);
    expect(c.text).not.toMatch(/ …$/);
  });

  it("teeth: nothing to say → no cover (the tile keeps its plain look)", () => {
    expect(textCover("   \n  ")).toBeNull();
    expect(textCover(null)).toBeNull();
  });

  it("both grids draw it, and the app's profile tiles carry the words", () => {
    expect(read("components/social/post-grid.tsx")).toMatch(/textCover\(/);
    expect(read("apps/mobile/src/components/PostGrid.tsx")).toMatch(/textCover\(/);
    for (const route of ["app/api/v1/app/profile/route.ts", "app/api/v1/app/people/[handle]/route.ts"]) {
      expect(read(route)).toMatch(/p\.mediaKind === "text" \? \{ text: p\.title \}/);
    }
  });
});
