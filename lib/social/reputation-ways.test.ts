import { describe, expect, it } from "vitest";

import { computeReputationScore, REPUTATION_RANKS, REPUTATION_WAYS, type ReputationSignals } from "./reputation";

const zero: ReputationSignals = { accountAgeDays: 0, posts: 0, followers: 0, friends: 0, engagementReceived: 0, views: 0, collections: 0, verified: false, bonus: 0 };
const score = (p: Partial<ReputationSignals>) => computeReputationScore({ ...zero, ...p });
const way = (key: string) => REPUTATION_WAYS.find((w) => w.key === key)!;

describe("how to rank up says what the formula really counts", () => {
  it("each capped way's maximum is the formula's", () => {
    expect(score({ posts: 10_000 })).toBe(way("posts").max);
    expect(score({ posts: 1 })).toBe(1); // 1.4 rounds to 1
    expect(score({ friends: 10_000 })).toBe(way("friends").max);
    expect(score({ collections: 10_000 })).toBe(way("collections").max);
    expect(score({ verified: true })).toBe(way("verified").max);
    expect(score({ accountAgeDays: 99_999 })).toBe(way("age").max);
  });
  it("the tenfold lines match the log scale", () => {
    // 9 → 99 engagement is one tenfold step: ~130 points; views ~60
    expect(score({ engagementReceived: 99 }) - score({ engagementReceived: 9 })).toBe(130);
    expect(score({ views: 99 }) - score({ views: 9 })).toBe(60);
  });
  it("a way the formula doesn't count fails here", () => {
    expect(score({ followers: 1_000_000 })).toBe(0); // followers are not a way, so none is listed
    expect(REPUTATION_WAYS.some((w) => (w.key as string) === "followers")).toBe(false);
  });
  it("ranks climb", () => {
    for (let i = 1; i < REPUTATION_RANKS.length; i++) expect(REPUTATION_RANKS[i]!.min).toBeGreaterThan(REPUTATION_RANKS[i - 1]!.min);
  });
});
