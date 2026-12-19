/**
 * Choosing a video's cover frame in the browser (lib/media/video-poster.ts). No imports, so it is tested on its own.
 * The app does the same by JPEG size (apps/mobile/src/features/create/cover-frame.ts).
 *
 * Owner 2026-12-19: videos that open on black got black covers, shown as black tiles in Explore and on Profile.
 */

/** Mean brightness (0–255) under which a frame counts as dark. */
export const DARK_LUMA = 24;

/** Times to try, in seconds: the old single time (0.5 s, or 10% in), then later early times, all inside the clip. */
export function posterTimes(duration: number): number[] {
  if (!(duration > 0.6)) return [0.2];
  const first = Math.min(Math.max(0.5, duration * 0.1), duration - 0.1);
  const later = [1.5, 3, 5].filter((t) => t > first && t < duration - 0.1);
  return [first, ...later];
}

/** Whether RGBA pixels are dark on average. Reads every 16th pixel: plenty for a mean. Empty data is not dark. */
export function isDarkFrame(rgba: ArrayLike<number>): boolean {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 2 < rgba.length; i += 64) {
    sum += 0.2126 * (rgba[i] ?? 0) + 0.7152 * (rgba[i + 1] ?? 0) + 0.0722 * (rgba[i + 2] ?? 0);
    n += 1;
  }
  return n > 0 && sum / n < DARK_LUMA;
}
