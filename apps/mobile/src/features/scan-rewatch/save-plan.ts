/**
 * Scan & Rewatch — saving from a pasted link, when the admin switch `app-media-saving` is ON.
 *
 * Owner, 2026-12-17: saving from other platforms' links works like the website's downloader, and is controlled
 * from the admin dashboard; while the switch is OFF the app keeps its standing sentence (link-check.ts) and the
 * server refuses too. These are the pure decisions; the screen does the I/O.
 */
import type { AppMediaPreview } from "@frenzsave/sdk";

import { MESSAGES } from "./link-check";

export type SaveFormat = AppMediaPreview["formats"][number];

/** What to save: the first video (the server lists best first), else the first image, else the first of anything. */
export function pickFormat(formats: SaveFormat[]): SaveFormat | null {
  return (
    formats.find((f) => f.kind === "video") ??
    formats.find((f) => f.kind === "image") ??
    formats[0] ??
    null
  );
}

/**
 * Every piece of media a link holds, as the website's downloader reads it (features/downloader/multi-link/state.ts):
 * items the server marked separate (a story's snaps, a carousel's slides) are one each; otherwise formats are
 * qualities of ONE post, so a video post is one item (the best video) and a post of several photos is each photo.
 */
export function pickItems(formats: SaveFormat[]): SaveFormat[] {
  const separate = formats.filter((f) => f.separate);
  if (separate.length > 1) return separate;
  const video = formats.find((f) => f.kind === "video" && !f.separate);
  if (video) return [video];
  const images = formats.filter((f) => f.kind === "image");
  if (images.length > 0) return images;
  const one = pickFormat(formats);
  return one ? [one] : [];
}

/** The line while a batch saves: "Saving 2 of 5…" with the current file's progress after it. */
export function batchLabel(index: number, total: number, inner: string): string {
  if (total <= 1) return inner;
  return `${index + 1} of ${total} · ${inner}`;
}

/** A file name the photo library accepts: the save id and a plain extension. */
export function fileNameFor(saveId: string, format: SaveFormat): string {
  const ext = /^[a-z0-9]{2,5}$/i.test(format.ext)
    ? format.ext.toLowerCase()
    : format.kind === "image"
      ? "jpg"
      : "mp4";
  return `frenz-${saveId.replace(/[^a-z0-9-]/gi, "")}.${ext}`;
}

/**
 * The sentence for a failed save. The native download reports the server's status inside its error text, so
 * the status is read from there: 403 is the admin switch (the app's own sentence, unchanged), 429 the limit.
 */
export function saveErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error ?? "");
  if (/\b403\b/.test(text)) return MESSAGES.thirdParty;
  if (/\b402\b/.test(text)) return FREE_SAVES_USED_UP;
  if (/\b429\b/.test(text)) return "You've reached today's saving limit.";
  if (/\b401\b/.test(text)) return "Sign in to save media.";
  if (/\b413\b/.test(text))
    return "That file is too large to save on your plan.";
  return "That didn't save. Check your connection and try again.";
}

/**
 * 0359/0365 (owner 2026-12-18, 2026-12-19): a free member has the admin's number of saves a MONTH in the app, per
 * account and phone, each after a short reward ad; used up → blocked until the 1st. Pro and Business save freely.
 * The server (GET /api/v1/app/media/file) decides; this is only what the screen says. The iPhone app never says where
 * to buy (App Store 3.1.1), so its lines name no plan.
 */
export const APP_FREE_SAVES = 5;
export const FREE_SAVES_USED_UP = "You've used this month's free saves.";

export type SaveAllowance = { pro: boolean; freeLimit: number; freeUsed: number; resetsAt?: string; rewardAd?: boolean } | null | undefined;

/** "1 Jan" — the day this month's saves come back (UTC, as the server counts). */
export function backOn(resetsAt: string | undefined): string | null {
  const t = resetsAt ? Date.parse(resetsAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
}

/** Whether the Save button can be used, and the line under it ("3 of 5 free saves left this month · back on 1 Jan"). */
export function allowanceView(a: SaveAllowance, ios: boolean): { canSave: boolean; line: string | null } {
  if (!a || a.pro) return { canSave: true, line: null };
  const back = backOn(a.resetsAt);
  const left = Math.max(0, a.freeLimit - a.freeUsed);
  if (left === 0) {
    const head = a.freeLimit === 0 ? "Saving isn't available on this account right now." : `${FREE_SAVES_USED_UP}${back ? ` They come back on ${back}.` : ""}`;
    return { canSave: false, line: ios || a.freeLimit === 0 ? head : `${head} Pro members save without a monthly limit.` };
  }
  const ad = a.rewardAd ? " Each save plays a short ad." : "";
  return { canSave: true, line: `${left} of ${a.freeLimit} free saves left this month${back ? ` · back on ${back}` : ""}.${ad}` };
}

/** Progress of a save: a 0–1 fraction (null when the size isn't known) and the line under the bar. */
export interface SaveProgress {
  fraction: number | null;
  label: string;
}

function mb(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;
}

/**
 * The bar's state from the download's counters. The server may not say the size (a streamed file reports a
 * total of 0 or -1); then the preview's estimated size is used, and with neither the bar is indeterminate —
 * never a made-up percentage.
 */
export function saveProgress(
  bytesWritten: number,
  totalBytes: number,
  estimate: number | null,
): SaveProgress {
  const total =
    totalBytes > 0 ? totalBytes : estimate && estimate > 0 ? estimate : null;
  if (!total)
    return {
      fraction: null,
      label: bytesWritten > 0 ? `Saving… ${mb(bytesWritten)}` : "Saving…",
    };
  const fraction = Math.max(0, Math.min(0.99, bytesWritten / total));
  return {
    fraction,
    label: `Saving… ${Math.round(fraction * 100)}% · ${mb(Math.min(bytesWritten, total))} of ${totalBytes > 0 ? "" : "about "}${mb(total)}`,
  };
}
