/**
 * Choosing a video's cover frame. No imports, so it is tested on its own.
 *
 * Owner 2026-12-19: "the cover should use the starting image not the starting video". Many videos open on black
 * (a fade-in, a dark intro), and a cover taken at a fixed 0.5 s showed as a black tile in Explore and on Profile.
 * Now a few early frames are taken and the first one that isn't dark wins: still the start of the video, never black.
 *
 * Dark frames are found by JPEG size. A black or near-black frame compresses to a few kilobytes; a real picture is
 * many times that. So a frame counts as lit when it is at least LIT_SHARE of the biggest frame taken.
 */

/** When frames are taken, in ms from the start. Covers the usual fade-ins (up to ~5 s). */
export const COVER_TIMES_MS = [500, 1500, 3000, 5000] as const;

/** A frame below this share of the biggest frame taken counts as dark. */
export const LIT_SHARE = 0.5;

/** The times to take frames at for a video of this length (unknown length: all of them). Never empty. */
export function coverTimes(durationMs: number | null | undefined): number[] {
  if (!durationMs || durationMs <= 0) return [...COVER_TIMES_MS];
  const fit = COVER_TIMES_MS.filter((t) => t < durationMs - 100);
  return fit.length > 0 ? fit : [0];
}

/** Which frame to use: the earliest that isn't dark. Frames in time order; null when there are none. */
export function pickCover<T extends { bytes: number }>(frames: T[]): T | null {
  if (frames.length === 0) return null;
  const biggest = Math.max(...frames.map((f) => f.bytes));
  return frames.find((f) => f.bytes >= biggest * LIT_SHARE) ?? frames[0] ?? null;
}
