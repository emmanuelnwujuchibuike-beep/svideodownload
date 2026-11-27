/**
 * Opens the full-screen Upgrade to Pro sheet from anywhere (owner, 2026-11-27: "make users who reach the daily limit see
 * a full screen professional premium luxurious high end upgrade to Pro with all Pro features and an Upgrade to Pro button
 * that opens direct checkout, not the pricing page"). The download manager (a plain module) and the player ask; the app
 * shell's trigger (features/monetization/upgrade-pro-trigger.tsx) listens. Dependency-free: the listener is on every page.
 */
export const UPGRADE_PRO_EVENT = "frenz:upgrade-pro";

export function requestUpgradeSheet(): void {
  try {
    window.dispatchEvent(new Event(UPGRADE_PRO_EVENT));
  } catch {
    /* no window */
  }
}
