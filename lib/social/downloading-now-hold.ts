/**
 * Holds back the "People who recently saved" prompt (features/social/downloading-now-mount.tsx) when the member chose to do
 * something else (owner 2026-12-14: "clicking Create your ad should make the add friends who recently saved not show").
 *
 * One module value, shared by the ad overlay that sets it and the mount that reads it — no storage, no event: the prompt is
 * only ever waiting in this same page session. `0` = not held.
 */
let heldAt = 0;

/** "Create your ad" was tapped: the prompt waiting now must not open. */
export function holdDownloadingNow(now: number = Date.now()): void {
  heldAt = now;
}

/** The tap was taken back: the prompt may open again. */
export function releaseDownloadingNow(): void {
  heldAt = 0;
}

/**
 * Is a prompt for a download that completed at `since` held back? Held when the tap came after that download, or when the member
 * is creating an ad right now (the /advertise flow — a tap during a preparing-stage ad can come before the download completes).
 */
export function downloadingNowHeld(since: number, path: string = typeof location === "undefined" ? "" : location.pathname): boolean {
  return (heldAt > 0 && heldAt >= since) || path === "/advertise" || path.startsWith("/advertise/");
}
