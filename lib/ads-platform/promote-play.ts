/**
 * Promote a post (0363) — what the ad PLAYERS need, and nothing else: no imports, so the website's ad player and the
 * app pay nothing for it. The rules for making a promotion are in promote-rules.ts.
 */

/**
 * The second at which a promoted post's video stops playing as an ad (owner: "the ad plays the first 30s, and Watch
 * full video opens the post"). Null = play the file as it is: not a promoted post, or the whole post fits.
 */
export function promotedStopAt(ad: { post?: string; play?: number | null; mediaType: string }, fileSeconds: number): number | null {
  if (!ad.post || ad.mediaType !== "video" || !ad.play || ad.play <= 0) return null;
  // a hair of slack, so a 30.02 s file isn't cut at 30 s for nothing
  return Number.isFinite(fileSeconds) && fileSeconds > ad.play + 0.25 ? ad.play : null;
}

/** The words on a promoted post's ad: the tap opens the post. Null = not a promoted post. */
export function promotedCta(ad: { post?: string; mediaType: string }): string | null {
  if (!ad.post) return null;
  return ad.mediaType === "video" ? "Watch full video" : "View post";
}
