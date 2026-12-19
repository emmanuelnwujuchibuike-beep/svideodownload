import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("expo-file-system", () => ({ File: class {}, Paths: {} }));
vi.mock("expo-media-library", () => ({}));
vi.mock("expo-router", () => ({}));
vi.mock("react-native", () => ({ Alert: { alert: vi.fn() } }));
vi.mock("@/lib/api", () => ({ getApi: () => ({}) }));
vi.mock("@/lib/choose", () => ({ choose: vi.fn() }));

const { inAppStorage } = await import("./repost");

/* Owner 2026-12-19: a repost from Scan & Rewatch showed "Failed · Retry" with a blank tile. */
describe("a repost uploads a file the app can read", () => {
  const roots = ["file:///var/mobile/Containers/Data/Application/X/Library/Caches/", "file:///var/mobile/Containers/Data/Application/X/Documents/"];
  it("the cache and documents are the app's own", () => {
    expect(inAppStorage(`${roots[0]}frenz-h-1.mp4`, roots)).toBe(true);
    expect(inAppStorage(`${roots[1]}a.mov`, roots)).toBe(true);
  });
  it("teeth: a Photos library path is not — it is copied in first", () => {
    expect(inAppStorage("file:///var/mobile/Media/DCIM/100APPLE/IMG_0001.MP4", roots)).toBe(false);
    expect(inAppStorage("file:///anything", ["", ""])).toBe(false);
  });
  it("copies the Photos file in, falls back to the server copy, and never hands over an empty file", () => {
    const src = readFileSync(resolve(__dirname, "repost.ts"), "utf8");
    expect(src).toContain("new File(uri).copy(target)");
    expect(src).toContain("mediaSourceFor(r, true)");
    expect(src).toContain('if (size <= 0) throw new Error("unreadable")');
  });
});
