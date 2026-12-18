import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import * as app from "./media-rules";

/** The server's rules file, read as text (the app's CI installs only the app's packages, not the website's). */
const rules = readFileSync(resolve(__dirname, "../../../../../lib/compose/rules.ts"), "utf8");
/** The body of an exported function in the rules file, from its name to the next top-level `}`. */
const fnBody = (name: string) => rules.slice(rules.indexOf(`export function ${name}`)).split("\n}\n")[0]!;

describe("Create's rules are the website's", () => {
  it("limits and types", () => {
    const pairs: [string, string][] = [
      ["MAX_ITEMS", String(app.MAX_ITEMS)],
      ["CAPTION_MAX", String(app.CAPTION_MAX)],
      ["IMAGE_MAX_BYTES", "30 * 1024 * 1024"],
      ["VIDEO_MAX_BYTES", "2 * 1024 * 1024 * 1024"],
      ["VIDEO_MAX_MS", "10 * 60 * 1000"],
      ["MULTIPART_FROM_BYTES", "24 * 1024 * 1024"],
      ["PART_BYTES", "8 * 1024 * 1024"],
    ];
    for (const [name, value] of pairs) expect(rules, name).toContain(`export const ${name} = ${value};`);
    expect(app.IMAGE_MAX_BYTES).toBe(30 * 1024 * 1024);
    expect(app.VIDEO_MAX_BYTES).toBe(2 * 1024 * 1024 * 1024);
    expect(app.VIDEO_MAX_MS).toBe(10 * 60 * 1000);
    expect(app.MULTIPART_FROM_BYTES).toBe(24 * 1024 * 1024);
    expect(app.PART_BYTES).toBe(8 * 1024 * 1024);
    expect(rules).toContain(`export const IMAGE_TYPES: Record<string, string> = ${JSON.stringify(app.IMAGE_TYPES).replace(/,/g, ", ").replace(/":/g, '": ').replace(/^\{/, "{ ").replace(/\}$/, " }")};`);
    expect(rules).toContain(`export const VIDEO_TYPES: Record<string, string> = ${JSON.stringify(app.VIDEO_TYPES).replace(/,/g, ", ").replace(/":/g, '": ').replace(/^\{/, "{ ").replace(/\}$/, " }")};`);
  });

  it("refuses in the server's words", () => {
    const server = fnBody("mediaProblem");
    const mine = app.mediaProblem.toString();
    for (const words of ["Videos must be MP4 or MOV.", "That video is bigger than 2 GB.", "Videos can be up to 10 minutes long.", "Photos must be JPG, PNG, WebP or HEIC.", "That photo is bigger than 30 MB."]) {
      expect(server, words).toContain(words);
      expect(mine, words).toContain(words);
    }
    expect(app.mediaProblem({ kind: "video", mime: "video/webm", sizeBytes: 10 })).toBe("Videos must be MP4 or MOV.");
    expect(app.mediaProblem({ kind: "video", mime: "video/mp4", sizeBytes: 10, durationMs: 11 * 60_000 })).toBe("Videos can be up to 10 minutes long.");
    expect(app.mediaProblem({ kind: "image", mime: "image/png", sizeBytes: 31 * 1024 ** 2 })).toBe("That photo is bigger than 30 MB.");
    expect(app.mediaProblem({ kind: "image", mime: "image/heic", sizeBytes: 100 })).toBeNull();
  });

  it("schedules within the website's window", () => {
    const server = fnBody("scheduleProblem");
    expect(server).toContain("now + 10 * 60_000");
    expect(server).toContain("now + 30 * 86_400_000");
    const now = Date.UTC(2026, 0, 1);
    expect(app.scheduleProblem(new Date(now + 5 * 60_000).toISOString(), now)).toBe("Schedule it at least 10 minutes from now.");
    expect(app.scheduleProblem(new Date(now + 20 * 60_000).toISOString(), now)).toBeNull();
    expect(app.scheduleProblem(new Date(now + 31 * 86_400_000).toISOString(), now)).toBe("You can schedule up to 30 days ahead.");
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
