import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

/* Owner 2026-12-18: "history video load after click, it should be opening instantly and next instantly". */
const resolveSpy = vi.fn();
vi.mock("expo-file-system", () => ({ File: class {}, Paths: {} }));
vi.mock("expo-media-library", () => ({ Asset: class {}, getPermissionsAsync: vi.fn(async () => ({ granted: false, canAskAgain: false })), requestPermissionsAsync: vi.fn() }));
vi.mock("@/lib/api", () => ({ getApi: () => (resolveSpy(), { bearerToken: async () => null, deviceId: async () => null, mediaFileUrl: () => "x" }) }));

const { mediaSourceFor, forgetSource, sourceKey } = await import("./media-source");
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("History opens instantly", () => {
  it("finds a source once: the tap's prefetch and the viewer share it", () => {
    const r = { id: "h1", saveId: "s1", kind: "video", url: "u" } as never;
    const a = mediaSourceFor(r);
    const b = mediaSourceFor(r);
    expect(a).toBe(b);
    a.catch(() => undefined);
    forgetSource(r, false);
    const c = mediaSourceFor(r);
    expect(c).not.toBe(a); // forgotten after it failed to play: looked for afresh
    c.catch(() => undefined);
    expect(sourceKey(r, true)).not.toBe(sourceKey(r, false));
  });
  it("History starts finding the item on tap", () => {
    expect(read("app/history.tsx")).toMatch(/prefetchSource\(r\);[^\n]*\n\s*router\.push/);
  });
  it("the viewer loads the next and previous items, and only the one on screen plays", () => {
    const v = read("app/history-view.tsx");
    expect(v).toMatch(/const near = \[queue\[index\], queue\[index \+ 1\], queue\[index - 1\]\]/);
    expect(v).toMatch(/setPlaying\(player, active && !paused\)/);
    expect(v).toMatch(/if \(!active\) return null;/);
    // kept by item, so stepping to the next one keeps its loaded player
    expect(v).toMatch(/key=\{`\$\{x\.id\}:\$\{f\.src\.uri\}`\}/);
  });
});
