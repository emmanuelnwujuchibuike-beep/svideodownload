import { describe, expect, it } from "vitest";

import {
  altTextFor,
  draftFieldsSchema,
  editsSchema,
  IMAGE_MAX_BYTES,
  mediaProblem,
  parseCaption,
  scheduleProblem,
  suggestCaptions,
  VIDEO_MAX_BYTES,
  VIDEO_MAX_MS,
} from "./rules";

describe("which files can be posted (owner brief 2.3)", () => {
  it("accepts photos and videos inside the limits", () => {
    expect(mediaProblem({ kind: "image", mime: "image/heic", sizeBytes: 4_000_000 })).toBeNull();
    expect(mediaProblem({ kind: "video", mime: "video/quicktime", sizeBytes: 900_000_000, durationMs: 9 * 60_000 })).toBeNull();
    expect(mediaProblem({ kind: "gif", mime: "image/gif", sizeBytes: 3_000_000 })).toBeNull();
  });
  it("teeth: refuses each limit with words the member understands", () => {
    expect(mediaProblem({ kind: "image", mime: "image/jpeg", sizeBytes: IMAGE_MAX_BYTES + 1 })).toMatch(/30 MB/);
    expect(mediaProblem({ kind: "image", mime: "image/bmp", sizeBytes: 10 })).toMatch(/JPG, PNG/);
    expect(mediaProblem({ kind: "video", mime: "video/webm", sizeBytes: 10 })).toMatch(/MP4 or MOV/);
    expect(mediaProblem({ kind: "video", mime: "video/mp4", sizeBytes: VIDEO_MAX_BYTES + 1 })).toMatch(/2 GB/);
    expect(mediaProblem({ kind: "video", mime: "video/mp4", sizeBytes: 10, durationMs: VIDEO_MAX_MS + 1 })).toMatch(/10 minutes/);
    expect(mediaProblem({ kind: "image", mime: "image/png", sizeBytes: 0 })).not.toBeNull();
  });
});

describe("hashtags and mentions in a caption", () => {
  it("finds them, lower-cased and unique, in any language", () => {
    expect(parseCaption("Jollof in #Lagos with @Ada_O and @ada_o! #LagosFood #lagos #ẹ̀kọ́")).toEqual({ hashtags: ["lagos", "lagosfood", "ẹ̀kọ́"], mentions: ["ada_o"] });
  });
  it("teeth: an email address, a URL fragment and a hex colour are not tags or mentions", () => {
    const r = parseCaption("mail me at chris@frenzsave.com, see site.com/#top and colour&#35; a#b");
    expect(r.mentions).toEqual([]);
    expect(r.hashtags).toEqual([]);
  });
  it("stops at 30 tags and 20 mentions", () => {
    const many = Array.from({ length: 40 }, (_, i) => `#t${i} @u${i}`).join(" ");
    const r = parseCaption(many);
    expect(r.hashtags).toHaveLength(30);
    expect(r.mentions).toHaveLength(20);
  });
});

describe("the draft's fields", () => {
  it("accepts a partial autosave", () => {
    expect(draftFieldsSchema.safeParse({ caption: "hi", audience: "close_friends", shareToStory: true }).success).toBe(true);
  });
  it("teeth: refuses an unknown field, an unknown audience and a 5-option poll", () => {
    expect(draftFieldsSchema.safeParse({ caption: "x", status: "published" }).success).toBe(false);
    expect(draftFieldsSchema.safeParse({ audience: "everyone" }).success).toBe(false);
    expect(draftFieldsSchema.safeParse({ poll: { options: ["a", "b", "c", "d", "e"], durationHours: 24 } }).success).toBe(false);
    expect(draftFieldsSchema.safeParse({ collaboratorIds: Array(4).fill("00000000-0000-4000-8000-000000000001") }).success).toBe(false);
    expect(draftFieldsSchema.safeParse({ caption: "x".repeat(2201) }).success).toBe(false);
    expect(draftFieldsSchema.safeParse({ block: { type: "link", url: "http://not-https.test" } }).success).toBe(false);
  });
  it("a schedule is 10 minutes to 30 days away", () => {
    const now = Date.parse("2026-11-06T12:00:00Z");
    expect(scheduleProblem("2026-11-06T12:15:00Z", now)).toBeNull();
    expect(scheduleProblem("2026-11-06T12:05:00Z", now)).toMatch(/10 minutes/);
    expect(scheduleProblem("2026-12-07T12:00:00Z", now)).toMatch(/30 days/);
  });
});

describe("non-destructive edits (brief 3.3)", () => {
  it("accepts the brief's own example", () => {
    const e = { filter: "lagos", filter_strength: 0.8, adjust: { brightness: 5, contrast: 0, saturation: 10, warmth: 0, vignette: 0, sharpen: 0 }, crop: { x: 0, y: 0.05, w: 1, h: 0.9, rotate: 0, flip_h: false, straighten: 0 }, trim: { start_ms: 2000, end_ms: 20000 }, cover_ms: 7400, overlays: [{ type: "text", text: "LET'S GO", font: "bold", color: "#FFFFFF", bg: true, x: 0.5, y: 0.2, scale: 1, rotate: 0 }] };
    expect(editsSchema.safeParse(e).success).toBe(true);
  });
  it("teeth: refuses a clip under 1 second, an adjustment past ±50 and a script in a colour", () => {
    expect(editsSchema.safeParse({ trim: { start_ms: 1000, end_ms: 1500 } }).success).toBe(false);
    expect(editsSchema.safeParse({ adjust: { brightness: 51 } }).success).toBe(false);
    expect(editsSchema.safeParse({ overlays: [{ type: "text", text: "x", font: "bold", color: "red;background:url(x)", bg: false, x: 0, y: 0, scale: 1, rotate: 0 }] }).success).toBe(false);
  });
});

describe("caption ideas and alt text, written without a model (owner, 2026-11-06)", () => {
  it("three ideas, one of each style, each short with at most 3 hashtags", () => {
    const c = suggestCaptions({ place: "Lagos", tags: ["lagos", "food", "naija", "extra"] }, 3);
    expect(c.map((x) => x.style)).toEqual(["playful", "story", "question"]);
    for (const x of c) {
      expect(x.text.length).toBeLessThan(220);
      expect((x.text.match(/#/g) ?? []).length).toBeLessThanOrEqual(3);
      expect(x.text).not.toMatch(/✨|undefined|\{at\}|\{q\}/);
    }
    expect(c[0]!.text).toContain("Lagos");
  });
  it("Regenerate gives different wording", () => {
    expect(suggestCaptions({}, 0).map((x) => x.text)).not.toEqual(suggestCaptions({}, 1).map((x) => x.text));
  });
  it("alt text says only what is known: shape, kind, length, place in the post", () => {
    expect(altTextFor({ kind: "video", width: 1080, height: 1920, durationMs: 12_400, position: 1, total: 3, author: "Chris" })).toBe("A portrait video, 12 seconds long 2 of 3 shared by Chris.");
    expect(altTextFor({ kind: "image", width: 1000, height: 1000, position: 0, total: 1 })).toBe("A square photo.");
  });
});
