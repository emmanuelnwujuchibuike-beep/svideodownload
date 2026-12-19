import "server-only";

import { isEnabled } from "@/lib/platform/flags-store";
import type { MediaFormat, VideoMetadata } from "@/types";

/**
 * The native app's "save from a link" (Scan & Rewatch), behind the admin switch `app-media-saving`.
 *
 * Owner, 2026-12-17: the app saves media from pasted links like the website's downloader, controlled from the
 * admin dashboard, OFF until the admin turns it on. While OFF the server refuses with the app's own standing
 * sentence, so an older build (or a hand-made request) can't get around the switch.
 */

export const APP_MEDIA_FLAG = "app-media-saving";

/** The app's standing sentence for another platform's link (apps/mobile/src/features/scan-rewatch/link-check.ts). */
export const APP_MEDIA_OFF_MESSAGE =
  "Frenz can't save media from other apps or sites. Add your own photos and videos with the upload button instead.";

/**
 * Is saving from links on for this member? Fails CLOSED: if the switch can't be read, the answer is no —
 * the opposite of the usual fail-open read, because ON is the state that needs the admin's say-so.
 */
export async function appMediaSavingOn(userId: string | null): Promise<boolean> {
  try {
    return await isEnabled(APP_MEDIA_FLAG, { plan: "free", isAdmin: false, userId });
  } catch {
    return false;
  }
}

/** What the app needs to show a preview and pick a format — never a direct CDN address (those stay server-side). */
export interface AppMediaPreview {
  title: string;
  platformName: string;
  thumbnail: string | null;
  durationSeconds: number | null;
  creator: string | null;
  /** The poster's @username and profile picture, where the platform gave them (History's viewer shows them). */
  creatorHandle: string | null;
  creatorAvatar: string | null;
  formats: {
    formatId: string;
    kind: MediaFormat["kind"];
    label: string;
    ext: string;
    filesize: number | null;
    /** A distinct piece of media (a story's snaps, a carousel's slides), not another quality of the same one. */
    separate: boolean;
    /** This item's own poster, for a link with several items, when the platform gave one (never the file's address). */
    thumbnail: string | null;
  }[];
}

export function toAppPreview(meta: VideoMetadata): AppMediaPreview {
  return {
    title: meta.title,
    platformName: meta.platformName,
    thumbnail: meta.thumbnail,
    durationSeconds: meta.durationSeconds,
    creator: meta.creator,
    creatorHandle: meta.creatorHandle ?? null,
    creatorAvatar: meta.creatorAvatar ?? null,
    formats: meta.formats.map((f) => ({
      formatId: f.formatId,
      kind: f.kind,
      label: f.label,
      ext: f.ext,
      filesize: f.filesize,
      separate: f.isSeparateItem === true,
      thumbnail: f.thumbnail ?? null,
    })),
  };
}
