/**
 * The Explore viewer's tray must not move when the post's numbers arrive (owner 2026-12-19: it loaded late, jumped,
 * and fast taps landed on the wrong button). Every counted button keeps its number's line from the first frame, and
 * the comment bar's Gift is decided before the post arrives.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const watch = readFileSync(resolve(__dirname, "../../app/watch.tsx"), "utf8");

function railShifts(src: string): string[] {
  const out: string[] = [];
  for (const label of ["Like", "Comments", "Save", "Share"]) {
    const btn = src.match(new RegExp(`<RailButton[^\\n]*label="${label}"[^\\n]*`))?.[0] ?? "";
    if (!/\bcounted\b/.test(btn)) out.push(`${label} grows when its count arrives`);
  }
  if (!/height: RAIL_COUNT_HEIGHT/.test(src)) out.push("the count line has no fixed height");
  if (/\{count !== undefined \? \(\s*<AppText/.test(src)) out.push("the count line only appears with a count");
  if (!/const canGift = post \? !post\.isOwner : /.test(src)) out.push("Gift waits for the post");
  return out;
}

describe("Explore viewer tray", () => {
  it("stays put while the post loads", () => {
    expect(railShifts(watch)).toEqual([]);
  });

  it("catches a tray that grows late (teeth)", () => {
    const bad = `<RailButton label="Like" count={1} />\n<RailButton label="Comments" counted />\n<RailButton label="Save" counted />\n<RailButton label="Share" counted />\n{count !== undefined ? (<AppText>x</AppText>) : null} const canGift = !!post && !post.isOwner;`;
    expect(railShifts(bad)).toEqual(["Like grows when its count arrives", "the count line has no fixed height", "the count line only appears with a count", "Gift waits for the post"]);
  });

  it("fetches the next video's numbers before it's swiped to", () => {
    expect(watch).toMatch(/const nextId = queue\[index \+ 1\]\?\.id \?\? null;/);
  });
});
