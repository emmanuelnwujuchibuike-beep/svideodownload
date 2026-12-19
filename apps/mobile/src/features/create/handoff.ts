/**
 * Repost from Scan & Rewatch (owner 2026-12-19: "make users can repost medias to everyone, friends or close friends
 * they saved through the scan and rewatch"). History hands one saved file and the audience to the post composer,
 * which adds it to its draft the moment the draft opens; the member still sees the post and taps Post themselves.
 *
 * A one-slot handoff in memory: taken once, so going back and opening New post again starts empty.
 */
import type { PostAudience } from "@frenzsave/sdk";

import type { PickedMedia } from "./upload";

/** The three audiences History offers, in the member's words, mapped to the composer's. */
export const REPOST_AUDIENCES = [
  { label: "Everyone", audience: "public" },
  { label: "Friends", audience: "frenz" },
  { label: "Close friends", audience: "close_friends" },
] as const satisfies readonly { label: string; audience: PostAudience }[];

export interface Handoff {
  media: PickedMedia;
  audience: PostAudience;
  caption: string;
}

let pending: Handoff | null = null;

export function handOff(h: Handoff): void {
  pending = h;
}

/** The waiting handoff, once; null when there is none. */
export function takeHandoff(): Handoff | null {
  const h = pending;
  pending = null;
  return h;
}

/** The caption a repost starts with: credit to the original poster and where it came from, when known. */
export function repostCaption(r: { creatorHandle?: string | null; creatorName?: string | null; platformName?: string | null }): string {
  const who = r.creatorHandle ? `@${r.creatorHandle.replace(/^@/, "")}` : r.creatorName?.trim() || null;
  const where = r.platformName?.trim() || null;
  if (who && where) return `via ${who} on ${where}`;
  if (who) return `via ${who}`;
  if (where) return `via ${where}`;
  return "";
}
