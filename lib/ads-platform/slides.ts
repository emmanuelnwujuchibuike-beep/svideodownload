/**
 * 🔴 SLIDES — a reward ad made of images (owner, 2026-12-02: "users able to upload images slide up to 5 image that slides after
 * 3 seconds and repeats, this only works for reward video so users can use slides as video. Each should slide after 3 seconds; if
 * the images are less than 5 the slide time per one should be increased so all plays well on 15 s. The slides can also be manually
 * slid or stopped by the user. A user who uploads slides can add external audio to the slide").
 *
 * Owner's choices (2026-12-02): 2 to 5 images; an optional track up to 30 s that starts with the first slide, restarts when the
 * slides repeat, stops when the viewer pauses, and is cut at the 15 s of the show.
 *
 * Pure — the browser (upload + player) and the server (checks) share every number here.
 */

export const SLIDES_MIN = 2;
export const SLIDES_MAX = 5;
/** one pass through every slide — the show's length, whatever the count */
export const SLIDESHOW_SECONDS = 15;
export const AUDIO_MAX_SECONDS = 30;
export const AUDIO_MAX_BYTES = 10 * 1024 * 1024;

/** How long each slide shows: 15 s shared by the slides — 5 → 3 s, 4 → 3.75 s, 3 → 5 s, 2 → 7.5 s. */
export function slideSeconds(count: number): number {
  const n = Math.min(SLIDES_MAX, Math.max(1, Math.floor(count) || 1));
  return SLIDESHOW_SECONDS / n;
}

/** Which slide is showing `elapsedMs` into the show (it repeats every 15 s). */
export function slideAt(elapsedMs: number, count: number): number {
  const n = Math.max(1, count);
  const inCycle = ((elapsedMs % (SLIDESHOW_SECONDS * 1000)) + SLIDESHOW_SECONDS * 1000) % (SLIDESHOW_SECONDS * 1000);
  return Math.min(n - 1, Math.floor(inCycle / (slideSeconds(n) * 1000)));
}

/** Where slide `index` starts in the show, in ms (a manual swipe jumps the show's clock here). */
export function slideStartMs(index: number, count: number): number {
  const n = Math.max(1, count);
  const i = ((index % n) + n) % n;
  return i * slideSeconds(n) * 1000;
}

/** The audio types a track may be (the buckets accept exactly these, 0334). */
export const AUDIO_MIME_TYPES = ["audio/mpeg", "audio/mp4", "audio/aac", "audio/wav"] as const;
export type AudioMime = (typeof AUDIO_MIME_TYPES)[number];
/** What the file picker offers — the browsers' many names for the same four types. */
export const AUDIO_ACCEPT = "audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/m4a,audio/aac,audio/x-aac,audio/wav,audio/x-wav,audio/wave,.mp3,.m4a,.aac,.wav";

/** One name per type, from the browser's type or, when it gives none, the file's extension. Null = not a track we take. */
export function normalizeAudioMime(type: string, name = ""): AudioMime | null {
  const t = type.toLowerCase();
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (t === "audio/mpeg" || t === "audio/mp3" || (!t && ext === "mp3")) return "audio/mpeg";
  if (t === "audio/mp4" || t === "audio/x-m4a" || t === "audio/m4a" || (!t && ext === "m4a")) return "audio/mp4";
  if (t === "audio/aac" || t === "audio/x-aac" || (!t && ext === "aac")) return "audio/aac";
  if (t === "audio/wav" || t === "audio/x-wav" || t === "audio/wave" || (!t && ext === "wav")) return "audio/wav";
  // some browsers call an .m4a or .mp3 "video/mp4" or nothing useful: the extension decides
  if (ext === "m4a") return "audio/mp4";
  if (ext === "mp3") return "audio/mpeg";
  return null;
}

/** The audio type from the file's first bytes (the server never trusts the declared one). */
export function sniffAudio(b: Uint8Array): AudioMime | null {
  if (b.length < 12) return null;
  const ascii = (from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len));
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WAVE") return "audio/wav";
  if (ascii(4, 4) === "ftyp") return "audio/mp4";
  if (ascii(0, 3) === "ID3") return "audio/mpeg";
  // ADTS (raw AAC) before MPEG audio: both start with a frame sync; ADTS has layer bits 00
  if (b[0] === 0xff && (b[1]! & 0xf6) === 0xf0) return "audio/aac";
  if (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return "audio/mpeg";
  return null;
}

export const AUDIO_EXT: Record<AudioMime, string> = { "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/aac": "aac", "audio/wav": "wav" };

/** A slideshow's problems before upload (count, track) — the slides themselves are checked as images. */
export function slideshowProblems(input: { slides: number; audio?: { bytes: number; seconds: number | null; mime: string | null } | null }): string[] {
  const out: string[] = [];
  if (input.slides < SLIDES_MIN) out.push("slides_too_few");
  if (input.slides > SLIDES_MAX) out.push("slides_too_many");
  const a = input.audio;
  if (a) {
    if (!a.mime || !(AUDIO_MIME_TYPES as readonly string[]).includes(a.mime)) out.push("audio_not_allowed");
    if (!(a.bytes > 0) || a.bytes > AUDIO_MAX_BYTES) out.push("audio_too_large");
    if (a.seconds !== null && a.seconds > AUDIO_MAX_SECONDS + 0.5) out.push("audio_too_long");
  }
  return out;
}
