import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { displayedCount, normalizeCounterSettings, SAMPLE_MULTIPLIER } from "./public-count";

/** owner 2026-12-03: the total downloads beside the paste box, and its Sample ×10 test switch — always labelled. */
describe("the download count", () => {
  it("is the real total while the switch is off", () => {
    expect(displayedCount(1234, normalizeCounterSettings(null))).toEqual({ value: 1234, sample: false });
    expect(normalizeCounterSettings({ sample: "yes" })).toEqual({ sample: false });
  });

  it("is ×10 and MARKED as a sample while it is on", () => {
    expect(displayedCount(1234, { sample: true })).toEqual({ value: 1234 * SAMPLE_MULTIPLIER, sample: true });
  });

  it("teeth: the page never shows a sample figure without its Sample label", () => {
    const count = readFileSync("features/downloads/download-count.tsx", "utf8");
    expect(count).toContain('sample ? "Sample total" : "Total downloads"');
    expect(readFileSync("features/downloads/download-count-sheet.tsx", "utf8")).toContain("Sample figures — a test view, not the real totals.");
  });
});
