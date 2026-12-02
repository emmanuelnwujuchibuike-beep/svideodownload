import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { creativeServingProblem, type SnapshotCreative, type SnapshotFormat } from "./eligibility";
import { normalizeAudioMime, slideAt, slideSeconds, slideshowProblems, slideStartMs, sniffAudio } from "./slides";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/**
 * Owner, 2026-12-02: "upload images slide up to 5 image that slides after 3 seconds and repeats … only for reward video … if the
 * images are less than 5 the slide time per one should be increased so all plays well on 15 s … manually slid or stopped by the
 * user … add external audio". Owner's choices: 2–5 images, a track up to 30 s, synced, cut at 15 s.
 */
describe("slideshow timing: 15 s shared by the slides, then repeat", () => {
  it("5 → 3 s, 4 → 3.75 s, 3 → 5 s, 2 → 7.5 s", () => {
    expect(slideSeconds(5)).toBe(3);
    expect(slideSeconds(4)).toBe(3.75);
    expect(slideSeconds(3)).toBe(5);
    expect(slideSeconds(2)).toBe(7.5);
  });
  it("the slide at a moment, and the show repeats after 15 s", () => {
    expect(slideAt(0, 5)).toBe(0);
    expect(slideAt(2999, 5)).toBe(0);
    expect(slideAt(3000, 5)).toBe(1);
    expect(slideAt(14_999, 5)).toBe(4);
    expect(slideAt(15_000, 5)).toBe(0);
    expect(slideAt(7_499, 2)).toBe(0);
    expect(slideAt(7_500, 2)).toBe(1);
  });
  it("a hand slide jumps the clock to that slide, wrapping both ways", () => {
    expect(slideStartMs(2, 5)).toBe(6000);
    expect(slideStartMs(5, 5)).toBe(0);
    expect(slideStartMs(-1, 3)).toBe(10_000);
  });
});

describe("slideshow limits (teeth)", () => {
  it("2–5 images; a track of a known type, ≤10 MB and ≤30 s", () => {
    expect(slideshowProblems({ slides: 2 })).toEqual([]);
    expect(slideshowProblems({ slides: 5, audio: { bytes: 1000, seconds: 30, mime: "audio/mpeg" } })).toEqual([]);
    expect(slideshowProblems({ slides: 1 })).toEqual(["slides_too_few"]);
    expect(slideshowProblems({ slides: 6 })).toEqual(["slides_too_many"]);
    expect(slideshowProblems({ slides: 3, audio: { bytes: 1000, seconds: 31, mime: "audio/mpeg" } })).toEqual(["audio_too_long"]);
    expect(slideshowProblems({ slides: 3, audio: { bytes: 11 * 1024 * 1024, seconds: 10, mime: "audio/mpeg" } })).toEqual(["audio_too_large"]);
    expect(slideshowProblems({ slides: 3, audio: { bytes: 1000, seconds: 10, mime: "audio/ogg" } })).toEqual(["audio_not_allowed"]);
  });
  it("audio types are read from the bytes, not the name", () => {
    const b = (...xs: number[]) => Uint8Array.from([...xs, ...new Array(16).fill(0)]);
    expect(sniffAudio(b(0x49, 0x44, 0x33))).toBe("audio/mpeg");
    expect(sniffAudio(b(0xff, 0xfb))).toBe("audio/mpeg");
    expect(sniffAudio(b(0xff, 0xf1))).toBe("audio/aac");
    expect(sniffAudio(Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]))).toBe("audio/mp4");
    expect(sniffAudio(Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]))).toBe("audio/wav");
    expect(sniffAudio(b(0x89, 0x50, 0x4e, 0x47))).toBeNull();
    expect(normalizeAudioMime("audio/x-m4a")).toBe("audio/mp4");
    expect(normalizeAudioMime("", "song.mp3")).toBe("audio/mpeg");
    expect(normalizeAudioMime("audio/ogg", "a.ogg")).toBeNull();
  });
});

describe("a slideshow serves only with 2+ published slides, only where the format takes slides", () => {
  const format = { code: "REWARD_VIDEO", media_types: ["video", "slides"], max_duration_seconds: 30 } as unknown as SnapshotFormat;
  const cr = (over: Partial<SnapshotCreative>): SnapshotCreative => ({
    id: "c", format_code: "REWARD_VIDEO", media_type: "slides", media_url: "https://x.supabase.co/a.webp", thumbnail_url: null,
    destination_url: "https://example.com", headline: null, description: null, duration_seconds: null, width: 720, height: 1280,
    file_size_bytes: 1, status: "active", validation_status: "valid", url_validation_status: "valid",
    slides: ["https://x.supabase.co/a.webp", "https://x.supabase.co/b.webp"], audio_url: null, ...over,
  });
  it("serves", () => expect(creativeServingProblem(cr({}), format)).toBeNull());
  it("teeth: one slide, no slides, or a format without slides refuses it", () => {
    expect(creativeServingProblem(cr({ slides: ["https://x.supabase.co/a.webp"] }), format)).toBe("slides_too_few");
    expect(creativeServingProblem(cr({ slides: null }), format)).toBe("slides_too_few");
    expect(creativeServingProblem(cr({}), { ...format, media_types: ["video"] })).toBe("media_type_not_allowed");
  });
});

describe("wired end to end", () => {
  it("migration 0334: the type, the columns, the formats, the buckets and the snapshot", () => {
    const m = read("supabase/migrations/0334_ad_slides_creatives.sql");
    expect(m).toContain("check (media_type in ('image', 'video', 'slides'))");
    expect(m).toContain("add column if not exists slides jsonb");
    expect(m).toContain("add column if not exists audio_url text");
    expect(m).toContain("where code in ('REWARD_VIDEO', 'DOWNLOAD_COMPLETED_INTERSTITIAL')");
    expect(m).toContain("'audio_url', cr.audio_url)");
    // the function is the last statement (DDL after a dollar-quote is skipped by the runner)
    expect(m.lastIndexOf("$$;")).toBeGreaterThan(m.lastIndexOf("alter table"));
    // no semicolon inside a quoted string (the runner splits on it)
    expect(/'[^'\n]*;[^'\n]*'/.test(m)).toBe(false);
  });
  it("every slide is checked and moderated on the server, and the player keeps watched time apart from the hand-slid clock", () => {
    const srv = read("lib/ads-platform/advertiser-server.ts");
    expect(srv).toContain("const m = await moderateCreative({ imageUrl: url, videoWithoutPoster: false, texts: [], destinationHost: destHost });");
    expect(srv).toContain("else if (!sniffed || sniffed !== declaredTrack) errors.push(\"audio_not_allowed\");");
    const show = read("features/ads-platform/serve/slideshow-media.tsx");
    expect(show).toContain("if (watched.current >= (cycles.current + 1) * CYCLE_MS) {");
    expect(show).not.toMatch(/setInterval|requestAnimationFrame/);
    // a stopped slideshow holds the skip countdown
    expect(read("features/ads-platform/serve/self-interstitial.tsx")).toContain('t.hasAttribute("data-ad-clock")');
  });
});
