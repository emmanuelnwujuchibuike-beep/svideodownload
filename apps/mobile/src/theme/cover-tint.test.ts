import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* Owner 2026-12-18: the violet/pink tint belongs to the profile cover when there is no cover picture — nowhere else.
   Other pages sit on the very light silver ground with white, glass, black and a touch of purple. */

const SRC = resolve(__dirname, "..");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) && !f.includes(".test.") ? [join(dir, f)] : []));
/** the profile covers (own, someone else's, and the edit preview) and the palette that defines the tint */
const COVERS = new Set(["app/(tabs)/profile.tsx", "app/u/[handle].tsx", "app/edit-profile.tsx", "theme/palette.ts"]);

const offenders = (list: { path: string; src: string }[]) =>
  list.filter(({ path, src }) => (!COVERS.has(path) && /bandTint|BrandBand|colors\.gradient\b(?!\[)/.test(src)) || /<Screen[^>]*\sband[\s>]/.test(src)).map((f) => f.path);

describe("the cover tint", () => {
  it("is used only by the profile covers", () => {
    const all = files(SRC).map((f) => ({ path: relative(SRC, f), src: readFileSync(f, "utf8") }));
    expect(all.length).toBeGreaterThan(20);
    expect(offenders(all)).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(offenders([{ path: "app/settings.tsx", src: "<Screen edges={[]} band>" }])).toEqual(["app/settings.tsx"]);
    expect(offenders([{ path: "app/x.tsx", src: "colors={theme.colors.bandTint}" }])).toEqual(["app/x.tsx"]);
    expect(offenders([{ path: "app/u/[handle].tsx", src: "colors={theme.colors.bandTint}" }])).toEqual([]);
  });
});
