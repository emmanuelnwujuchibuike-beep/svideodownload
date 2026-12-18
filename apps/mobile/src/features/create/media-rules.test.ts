import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import * as server from "../../../../../lib/compose/rules";
import * as app from "./media-rules";

describe("Create's rules are the website's", () => {
  it("limits and types", () => {
    const pairs: [string, number, number][] = [
      ["MAX_ITEMS", app.MAX_ITEMS, server.MAX_ITEMS],
      ["CAPTION_MAX", app.CAPTION_MAX, server.CAPTION_MAX],
      ["IMAGE_MAX_BYTES", app.IMAGE_MAX_BYTES, server.IMAGE_MAX_BYTES],
      ["VIDEO_MAX_BYTES", app.VIDEO_MAX_BYTES, server.VIDEO_MAX_BYTES],
      ["VIDEO_MAX_MS", app.VIDEO_MAX_MS, server.VIDEO_MAX_MS],
      ["MULTIPART_FROM_BYTES", app.MULTIPART_FROM_BYTES, server.MULTIPART_FROM_BYTES],
      ["PART_BYTES", app.PART_BYTES, server.PART_BYTES],
    ];
    for (const [name, mine, theirs] of pairs) expect(mine, name).toBe(theirs);
    expect(app.IMAGE_TYPES).toEqual(server.IMAGE_TYPES);
    expect(app.VIDEO_TYPES).toEqual(server.VIDEO_TYPES);
  });

  it("refuses exactly what the server refuses, in its words", () => {
    const cases = [
      { kind: "video", mime: "video/webm", sizeBytes: 10 },
      { kind: "video", mime: "video/mp4", sizeBytes: 3 * 1024 ** 3 },
      { kind: "video", mime: "video/mp4", sizeBytes: 10, durationMs: 11 * 60_000 },
      { kind: "image", mime: "image/bmp", sizeBytes: 10 },
      { kind: "image", mime: "image/png", sizeBytes: 31 * 1024 ** 2 },
      { kind: "image", mime: "image/heic", sizeBytes: 100 },
      { kind: "video", mime: "video/quicktime", sizeBytes: 100, durationMs: 1000 },
    ] as const;
    for (const c of cases) expect(app.mediaProblem(c), JSON.stringify(c)).toBe(server.mediaProblem(c));
  });

  it("schedules within the website's window", () => {
    const now = Date.UTC(2026, 0, 1);
    for (const off of [5 * 60_000, 20 * 60_000, 31 * 86_400_000]) {
      const iso = new Date(now + off).toISOString();
      expect(app.scheduleProblem(iso, now)).toBe(server.scheduleProblem(iso, now));
    }
  });

  it("caption limits are the website's", () => {
    const cap = readFileSync(resolve(__dirname, "../../../../../lib/social/caption.ts"), "utf8");
    expect(cap).toContain(`export const CAPTION_MAX_WORDS = ${app.REEL_CAPTION_MAX_WORDS};`);
    expect(cap).toContain(`export const CAPTION_MAX_CHARS = ${app.REEL_CAPTION_MAX_CHARS};`);
    expect(readFileSync(resolve(__dirname, "../../../../../features/create/surfaces/story-composer.tsx"), "utf8")).toContain(`maxLength={${app.STORY_CAPTION_MAX}}`);
    expect(app.clampWords("a b  c d", 3)).toBe("a b  c");
    expect(app.clampWords("a b", 3)).toBe("a b");
  });

  it("reel and story cap is the website composer's", () => {
    expect(readFileSync(resolve(__dirname, "../../../../../features/create/composer-core.ts"), "utf8")).toContain(`export const MAX_BYTES = ${app.STORY_MAX_BYTES / 1024 / 1024} * 1024 * 1024;`);
  });
});

describe("helpers", () => {
  it("knows a file's type and kind", () => {
    expect(app.mimeOf({ uri: "file:///a/IMG_1.MOV" })).toBe("video/quicktime");
    expect(app.mimeOf({ uri: "x", mimeType: "image/HEIC" })).toBe("image/heic");
    expect(app.kindOf("image/gif")).toBe("gif");
    expect(app.kindOf("video/mp4")).toBe("video");
    expect(app.kindOf("audio/mpeg")).toBeNull();
    expect(app.extOf("video/quicktime")).toBe("mov");
  });

  it("refuses a photo as a reel, and big story files", () => {
    expect(app.storyProblem({ kind: "image", sizeBytes: 10 }, true)).toMatch(/Reels are videos/);
    expect(app.storyProblem({ kind: "video", sizeBytes: 101 * 1024 ** 2 }, false)).toMatch(/100 MB/);
    expect(app.storyProblem({ kind: "image", sizeBytes: 10 }, false)).toBeNull();
  });

  it("splits a file into 8 MB pieces", () => {
    const size = 2 * app.PART_BYTES + 5;
    expect(app.pieceRange(1, size)).toEqual({ start: 0, length: app.PART_BYTES });
    expect(app.pieceRange(3, size)).toEqual({ start: 2 * app.PART_BYTES, length: 5 });
  });

  it("makes draft ids of the website's shape", () => {
    expect(app.newClientDraftId()).toMatch(/^cd_[0-9a-f]{32}$/);
  });
});
