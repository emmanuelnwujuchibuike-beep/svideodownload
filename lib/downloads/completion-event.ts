/**
 * The window event fired when a download actually finishes.
 *
 * ── Why an event rather than `onDownloadCompleted()` ──────────────────────────
 *
 * The download manager already has a perfectly good subscription API. But it is
 * a 900-line `"use client"` module that pulls in analytics, the history store,
 * IndexedDB media storage, the toast system and the save-to-device helpers —
 * so *importing* it is the expensive part, not listening to it.
 *
 * The post-download ad has to be armed on EVERY page (owner, 2026-08-30:
 * "landing pages and download, history and all pages"), which means mounting
 * its trigger in the root layout's `DeferredShell`. Importing the manager there
 * would put all of that on every single page's bundle and straight through the
 * 1.6s / 275 KiB landing budget.
 *
 * This is the same trade `lib/monetization/monetag-events.ts` already documents
 * for the same reason: one dependency-free constant, so the listener costs
 * nothing and only the DISPATCHER — the manager, which is by definition already
 * loaded whenever a download is running — carries the weight.
 */
export const DOWNLOAD_COMPLETED_EVENT = "frenz:download:completed";

/**
 * Fired when a download ENTERS its preparing stage (the server is extracting the file, no byte has
 * streamed yet). The "Earn credits" modal rides this, not the completion event: owner, 2026-10-15,
 * "it shouldn't show when a download finishes, it should show during preparing". Same
 * dependency-free-constant reason as above.
 */
export const DOWNLOAD_PREPARING_EVENT = "frenz:download:preparing";

/**
 * Fired when a download stops at the daily limit (2026-11-29). The "Earn credits" modal closes — or never opens — on it:
 * owner, "they shouldn't show together with the earn credit", the limit card and its Go Pro are the one thing on screen.
 */
export const DOWNLOAD_LIMIT_EVENT = "frenz:download:limit";

/**
 * What the preparing event carries (2026-11-27). The download-complete ad now plays HERE, before the file arrives
 * (owner: "make the download complete ad play before download starts, not when it completes, so users don't exit
 * before watching the ad … the download should still prepare and download while the ad is playing; if the ad is
 * stopped by network or exit, the download stops also").
 *
 *   attempt  1 on the first try — an automatic retry is the same download and gets no second ad
 *   stop()   ends this download (and its batch) because its ad was cut short; a no-op once the file has landed
 */
export interface DownloadPreparingDetail {
  id: string;
  batchId: string | null;
  attempt: number;
  stop: (reason: "ad_interrupted" | "ad_exited") => void;
}
