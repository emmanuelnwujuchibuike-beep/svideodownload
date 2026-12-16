import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
  Owner 2026-12-16: "profile videos always load each entry even if I have entered the video before, and I told you the
  first 5 videos on profile should warm up on stream model, and they also load about 3 times before playing".
*/
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const grid = read("features/social/profile-media-grid.tsx");
const hook = read("features/social/use-profile-media-viewer.ts");
const warm = read("features/reels/warm-reels.ts");

const ok = (g: string, h: string, w: string) =>
  // the first 5 videos warm, item AND stream bytes
  g.includes("export const PROFILE_WARM_VIDEOS = 5;") &&
  g.includes(".slice(0, PROFILE_WARM_VIDEOS).map((p) => p.id),\n    { media: true },") &&
  w.includes("if (media) warmReelMedia(j.item);") &&
  w.includes("if (hls) prefetchStream(hls);") &&
  // an entry already seen opens with no request: memory, then the device, then the network — and a fetch is kept
  h.includes("const known = knownItem(id);\n  if (known) return known;") &&
  h.includes("primeReelItem(item);\n      keepReelItem(item);") &&
  // the tapped clip gets a head start; the neighbours never fire all at once
  h.includes("await new Promise((r) => setTimeout(r, NEIGHBOUR_HEAD_START_MS));") &&
  !h.includes("Promise.all(neighbours.map");

describe("profile videos: warmed, remembered, and the tapped clip first", () => {
  it("is wired", () => {
    expect(ok(grid, hook, warm)).toBe(true);
  });
  it("teeth: no warm, a re-fetch on every entry, or the old burst of neighbours fails", () => {
    expect(ok(grid.replace("{ media: true },", "{},"), hook, warm)).toBe(false);
    expect(ok(grid, hook.replace("if (known) return known;", ""), warm)).toBe(false);
    expect(ok(grid, hook.replace("await new Promise((r) => setTimeout(r, NEIGHBOUR_HEAD_START_MS));", ""), warm)).toBe(false);
    expect(ok(grid, hook, warm.replace("if (hls) prefetchStream(hls);", ""))).toBe(false);
  });
});
