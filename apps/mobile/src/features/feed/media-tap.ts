/**
 * Tapping a feed post's picture or video (owner 2026-12-18: "double tapping to like doesn't work"):
 * two taps close together like the post, as on Instagram and TikTok; one tap on its own does the
 * media's own thing (a video turns its sound on or off). Pure, so it can be tested.
 */

/** How close two taps must be to count as a double tap. */
export const DOUBLE_TAP_MS = 280;

/** What a tap at `now` is, given when the last single tap landed (null = none waiting). */
export function tapKind(lastTapAt: number | null, now: number, windowMs: number = DOUBLE_TAP_MS): "double" | "first" {
  return lastTapAt !== null && now - lastTapAt <= windowMs ? "double" : "first";
}

/**
 * What a double tap does: like the post if it isn't liked yet. Never unlikes — a second double tap on a liked
 * post only shows the heart again. Signed out, it asks you to sign in.
 */
export function doubleTapAction(liked: boolean, signedIn: boolean): "like" | "heart-only" | "sign-in" {
  if (!signedIn) return "sign-in";
  return liked ? "heart-only" : "like";
}
