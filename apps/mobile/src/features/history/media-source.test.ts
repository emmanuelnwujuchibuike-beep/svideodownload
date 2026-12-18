import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system", () => ({ File: class {}, Paths: {} }));
vi.mock("expo-media-library", () => ({ Asset: class {}, getPermissionsAsync: vi.fn(), requestPermissionsAsync: vi.fn() }));
vi.mock("@/lib/api", () => ({ getApi: vi.fn() }));

const { cacheNameFor } = await import("./media-source");

/* Owner 2026-12-18: a saved video in History showed iOS's crossed-out play icon. */
const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("where History plays a save from", () => {
  it("asks for read access to Photos (saving only had add-only access)", () => {
    const src = read("./media-source.ts");
    expect(src).toMatch(/requestPermissionsAsync\(false\)/);
    expect(src).not.toMatch(/requestPermissionsAsync\(true\)/);
  });
  it("🔴 falls back to a downloaded copy, never a stream iOS can't play, under the same save id", () => {
    const src = read("./media-source.ts");
    expect(src).toMatch(/File\.downloadFileAsync\(/);
    expect(src).toMatch(/saveId: r\.saveId \?\? r\.id/);
    expect(src).not.toMatch(/return \{\s*uri: api\.mediaFileUrl/);
  });
  it("names the cache file by save id and kind", () => {
    expect(cacheNameFor({ id: "x", saveId: "s1/../", kind: "video" })).toBe("frenz-h-s1.mp4");
    expect(cacheNameFor({ id: "x", saveId: undefined, kind: "audio" })).toBe("frenz-h-x.m4a");
  });
  it("the viewer says so itself when a file won't play, after one try from the server", () => {
    const viewer = read("../../app/history-view.tsx");
    expect(viewer).toMatch(/status === "error"\) onError\(\)/);
    expect(viewer).toMatch(/mediaSourceFor\(x, true\)/);
  });
});
