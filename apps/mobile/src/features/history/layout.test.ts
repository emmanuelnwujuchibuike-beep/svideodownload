import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system", () => ({ File: class {}, Paths: {} }));

const { DEFAULT_LAYOUT, parseLayout } = await import("./layout-pref");

/* Owner 2026-12-19: the library "should be grid like the explore grid by default then users can set it for list form". */
describe("History's layout", () => {
  it("is the grid unless the member chose the list", () => {
    expect(DEFAULT_LAYOUT).toBe("grid");
    expect(parseLayout(null)).toBe("grid");
    expect(parseLayout("garbage")).toBe("grid");
    expect(parseLayout("list")).toBe("list");
    expect(parseLayout(" list\n")).toBe("list");
  });
  it("the tile is Explore's card shape, not a copy of its numbers", () => {
    const tile = readFileSync(resolve(__dirname, "HistoryTile.tsx"), "utf8");
    expect(tile).toContain('import { MediaPill, TALL_GAP, TALL_RATIO } from "@/features/explore/DiscoverParts"');
    expect(tile).toContain("width * TALL_RATIO");
  });
  it("History and the Scan & Rewatch library show the grid, and History has the switch", () => {
    const screen = readFileSync(resolve(__dirname, "../../app/history.tsx"), "utf8");
    expect(screen).toContain('layout === "grid" ? (\n          <HistoryGrid');
    expect(screen).toContain('setHistoryLayout(layout === "grid" ? "list" : "grid")');
    // teeth: the switch is a glass header button (the iOS rule)
    expect(screen).toMatch(/<GlassButton\s+icon=\{layout === "grid"/);
    const scan = readFileSync(resolve(__dirname, "../../app/scan-rewatch.tsx"), "utf8");
    expect(scan).toContain('libraryLayout === "grid" ? (\n          <HistoryGrid');
  });
});
