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
  if (/\b429\b/.test(text)) return "You've reached today's saving limit.";
  if (/\b401\b/.test(text)) return "Sign in to save media.";
  if (/\b413\b/.test(text))
    return "That file is too large to save on your plan.";
  return "That didn't save. Check your connection and try again.";
}
