import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { playable, viewerQueue, viewerSubtitle, type HistoryRecord } from "./history-state";
import { setViewerQueue, takeViewerQueue } from "./viewer-queue";

const rec = (id: string, status: "saved" | "failed" = "saved"): HistoryRecord => ({ id, url: `https://x/${id}`, formatId: "720", kind: "video", title: id, platformName: "TikTok", thumbnail: null, label: "720p", savedAt: "2026-12-18T00:00:00Z", status, favorite: false, private: false });

describe("History viewer", () => {
  it("plays saved items only, and queues the list on screen from the one tapped", () => {
    expect(playable(rec("a"))).toBe(true);
    expect(playable(rec("b", "failed"))).toBe(false);
    expect(viewerQueue([rec("a"), rec("b", "failed"), rec("c")], "c")).toEqual({ ids: ["a", "c"], index: 1 });
  });
  it("says what it is and when, or the poster's @username", () => {
    expect(viewerSubtitle({ kind: "video", platformName: "TikTok", creatorHandle: null }, "2h")).toBe("Video · TikTok · 2h");
    expect(viewerSubtitle({ kind: "audio", platformName: "TikTok", creatorHandle: "@amy" }, "now")).toBe("@amy · TikTok · now");
  });
  it("takes the queue once, and only for the item it was set for", () => {
    setViewerQueue("a", ["a", "c"]);
    expect(takeViewerQueue("a")).toEqual(["a", "c"]);
    expect(takeViewerQueue("a")).toEqual(["a"]);
    setViewerQueue("a", ["a", "c"]);
    expect(takeViewerQueue("z")).toEqual(["z"]);
  });
  it("a save keeps its Photos id so History can play it, and the viewer never uses the iOS player", () => {
    const save = readFileSync(resolve(__dirname, "../scan-rewatch/save-items.ts"), "utf8");
    expect(save).toMatch(/const asset = await Asset\.create\(file\.uri\)/);
    expect(save).toMatch(/assetId: asset\.id/);
    const viewer = readFileSync(resolve(__dirname, "../../app/history-view.tsx"), "utf8");
    expect(viewer).toContain("nativeControls={false}");
    expect(viewer).not.toMatch(/nativeControls(?!=\{false\})/);
  });
});
