import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { COOLDOWN_MS } from "./rating-prompt";

const src = readFileSync("features/feedback/rating-prompt.tsx", "utf8");

describe("rating prompt cadence (owner 2026-11-02: every two days, after the day's second download)", () => {
  it("waits exactly two days between showings", () => {
    expect(COOLDOWN_MS).toBe(2 * 24 * 60 * 60 * 1000);
  });

  it("the two days start when the card is SHOWN, so an ignored card can't come back sooner", () => {
    const shown = src.indexOf('remember("shown")');
    const asking = src.indexOf('s === "hidden" ? "asking" : s');
    expect(shown).toBeGreaterThan(-1);
    expect(asking).toBeGreaterThan(shown);
  });

  it("a single download asks only from the day's second one", () => {
    expect(src).toContain("const DAILY_THRESHOLD = 2;");
    expect(src).toContain("getDailySingleDownloadCount() >= DAILY_THRESHOLD");
  });
});
