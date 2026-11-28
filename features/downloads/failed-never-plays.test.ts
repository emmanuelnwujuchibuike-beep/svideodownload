import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it } from "vitest";

import type { DownloadRecord } from "@/types";

import { closePlayer, isPlayable, isPlayerOpen, openPlayer, openPlayerQueue } from "./player-store";

// Owner, 2026-11-27: "failed download still plays on history and users still save through history". A failed or
// cancelled record stays in History to be RETRIED, but it must never reach the player — no file, nothing to save.
const rec = (id: string, status?: string) => ({ id, url: `https://x/${id}`, formatId: "f", kind: "video", status }) as unknown as DownloadRecord;

describe("only a completed download plays", () => {
  beforeEach(() => closePlayer());

  it("isPlayable: completed (or an old record with no status) only", () => {
    expect(isPlayable(rec("a"))).toBe(true);
    expect(isPlayable(rec("b", "completed"))).toBe(true);
    expect(isPlayable(rec("c", "failed"))).toBe(false);
    expect(isPlayable(rec("d", "canceled"))).toBe(false);
  });

  it("the player does not open on a failed record, alone or tapped in a queue", () => {
    openPlayer(rec("x", "failed"));
    expect(isPlayerOpen()).toBe(false);
    openPlayerQueue([rec("ok"), rec("bad", "failed")], 1);
    expect(isPlayerOpen()).toBe(false);
    // teeth: a completed one still opens
    openPlayerQueue([rec("ok"), rec("bad", "failed")], 0);
    expect(isPlayerOpen()).toBe(true);
    closePlayer();
    openPlayer(rec("fine", "completed"));
    expect(isPlayerOpen()).toBe(true);
  });

  it("History retries a failed tile instead of playing it, and the player never fetches one", () => {
    const gallery = readFileSync("features/history/media-gallery.tsx", "utf8");
    expect(gallery).toMatch(/if \(tapped && !isPlayable\(tapped\)\) \{\s*retry\.begin\(tapped\);\s*return;\s*\}/);
    const player = readFileSync("features/downloads/download-player.tsx", "utf8");
    const guard = player.indexOf("if (!isPlayable(rec)) {");
    const fetchAt = player.indexOf("const res = await fetchRecordMedia(rec, controller.signal);");
    expect(guard).toBeGreaterThan(0);
    expect(fetchAt).toBeGreaterThan(guard);
  });
});
