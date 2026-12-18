/**
 * The rules behind the chat's "Media, links & files" sheet (MediaSheet.tsx), kept pure so tests can hold them.
 */
import type { ChatLinkItem, ChatMediaItem, ChatMediaTab } from "@frenzsave/sdk";

import type { MediaTile } from "./chat-state";

export const MEDIA_TAB_LABELS: Record<ChatMediaTab, string> = { media: "Media", links: "Links", files: "Files" };
export const MEDIA_TAB_EMPTY: Record<ChatMediaTab, string> = {
  media: "Photos and videos shared in this chat show here.",
  links: "Links shared in this chat show here.",
  files: "Documents and audio shared in this chat show here.",
};

/** Add a page to what's loaded: newest first, each item once (a retried page never doubles a row). */
export function mergePage<T extends { id: string }>(have: T[], page: T[]): T[] {
  const seen = new Set(have.map((i) => i.id));
  return [...have, ...page.filter((i) => !seen.has(i.id) && (seen.add(i.id), true))];
}

/** The photos and videos as the full-screen viewer's tiles (anything else is left out). */
export function tilesFrom(items: ChatMediaItem[]): MediaTile[] {
  return items.flatMap((i) =>
    i.kind === "image" || i.kind === "video" ? [{ kind: i.kind, url: i.url, thumb: i.thumbnailUrl, width: i.width, height: i.height, durationMs: i.durationMs }] : [],
  );
}

/** A file's shown name: its own, else the last part of its address, else its kind. */
export function itemName(i: ChatMediaItem): string {
  if (i.filename) return i.filename;
  const last = decodeURIComponent(i.url.split("?")[0]!.split("/").pop() ?? "");
  return last || (i.kind === "audio" ? "Audio" : "Document");
}

/** Only web links open from the Links tab (through the leave warning); anything else is shown, not opened. */
export function openableLink(l: ChatLinkItem): boolean {
  return /^https?:\/\//i.test(l.url);
}

