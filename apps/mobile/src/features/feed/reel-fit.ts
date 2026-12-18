/**
 * How a reel fills the screen: the website's rule (lib/media/aspect.ts `isReelsShaped`; owner 2026-08-17, again
 * 2026-12-18: "only 16x9 vertical should full screen — a square video was stretched from top to bottom"). Only media
 * at or beyond reels tallness (9:16, width ÷ height ≤ 0.5625) fills the screen and may lose a sliver to do it;
 * everything else (4:5, square, landscape) keeps its whole picture, centred over a blurred copy of itself.
 * Until the shape is known it is shown whole: nothing is ever cropped on a guess.
 */
export const REELS_SHAPE_RATIO = 9 / 16;

export function mediaRatio(w?: number | null, h?: number | null): number | null {
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

export function reelFit(ratio: number | null): "cover" | "contain" {
  return ratio !== null && ratio <= REELS_SHAPE_RATIO ? "cover" : "contain";
}

/**
 * The best-known shape, most trusted first: the stored size of the media, then the poster's own pixels (always the
 * picture as shown), then the video track (iOS may report it before rotation, so it is the last resort).
 */
export function knownRatio(...sizes: ({ width?: number | null; height?: number | null } | null | undefined)[]): number | null {
  for (const s of sizes) {
    const r = mediaRatio(s?.width, s?.height);
    if (r !== null) return r;
  }
  return null;
}
