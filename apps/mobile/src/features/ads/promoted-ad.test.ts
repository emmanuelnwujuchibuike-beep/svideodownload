import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import * as web from "../../../../../lib/ads-platform/promote-play";
import { promotedCta, promotedStopAt } from "./self-ads";

/* 0363 — promote a post. The app keeps its own copy of the website's player rules (it can't import lib/ads-platform). */
const cases: [Parameters<typeof promotedStopAt>[0], number][] = [
  [{ post: "p", play: 30, mediaType: "video" }, 75],
  [{ post: "p", play: 30, mediaType: "video" }, 20],
  [{ post: "p", play: 30, mediaType: "video" }, 30.1],
  [{ post: "p", play: 15, mediaType: "video" }, Number.NaN],
  [{ post: "p", play: null, mediaType: "video" }, 75],
  [{ post: "p", play: 30, mediaType: "image" }, 75],
  [{ mediaType: "video" }, 75],
];

describe("the app plays a promoted post as the website does", () => {
  it.each(cases)("%j at %s s", (ad, secs) => {
    expect(promotedStopAt(ad, secs)).toBe(web.promotedStopAt(ad, secs));
    expect(promotedCta(ad)).toBe(web.promotedCta(ad));
  });
  it("teeth: the cases include a cut and a whole play", () => {
    expect(cases.map(([a, s]) => promotedStopAt(a, s))).toEqual(expect.arrayContaining([30, null]));
  });
  it("the Feed card stops it, shows the words, and opens the post in the app", () => {
    const card = readFileSync(resolve(__dirname, "FeedAd.tsx"), "utf8");
    expect(card).toContain("promotedStopAt(ad, player.duration)");
    expect(card).toContain("router.push(`/post/${ad.post}`");
    expect(card).toContain("{cta}");
  });
});
