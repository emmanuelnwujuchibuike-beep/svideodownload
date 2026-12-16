"use client";

import { fetchRecordMedia, fetchVaultCopy } from "@/features/downloads/fetch-download";
import { keepSessionMedia, warmSessionMedia } from "@/features/history/private/session-media";
import { deleteMedia, getMedia, mediaKey } from "@/features/downloads/local-media";
import { forgetLocally, getSnapshot, restoreLocally } from "@/features/history/store";
import { HISTORY_THUMB_CACHE } from "@/features/history/thumb-keep";
import { remoteId } from "@/features/history/sync";
import { PLATFORMS } from "@/lib/platforms";
import type { DownloadRecord, MediaKind, PlatformId } from "@/types";

/**
 * PRIVATE HISTORY — the browser side (owner 2026-12-15, migration 0354, app/api/history/private).
 *
 * Nothing here decides anything about access: the server does. This only asks it, and keeps the device honest —
 * when an item goes private its device copy, its saved picture and its cached thumbnail are deleted, and it leaves
 * this device's History list (and search) at once.
 */

export type PrivateItem = {
  id: string;
  match: string;
  // only while unlocked (locked, the server sends just the id and the fingerprint)
  title?: string;
  kind?: string;
  platform?: string;
  createdAt?: string;
  url?: string;
  thumbnail?: string | null;
  formatId?: string;
  qualityLabel?: string;
  size?: number | null;
};

export type PrivateState = {
  signedIn: boolean;
  pinSet: boolean;
  lockedUntil: string | null;
  unlocked: boolean;
  timeoutMinutes: number;
  vault: boolean;
  /** bytes kept in Private and the plan cap (null = none, Pro / Business); null when it couldn't be read */
  storage: { used: number; limit: number | null } | null;
  items: PrivateItem[];
};

export type Answer<T = Record<string, unknown>> = { ok: true; data: T } | { ok: false; status: number; error: string; reason?: string; retryAfter?: string | null };

const ENDPOINT = "/api/history/private";

export async function getPrivateState(): Promise<PrivateState | null> {
  try {
    const r = await fetch(ENDPOINT, { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) return null;
    const j = (await r.json()) as Partial<PrivateState>;
    if (!j.signedIn) return { signedIn: false, pinSet: false, lockedUntil: null, unlocked: false, timeoutMinutes: 5, vault: false, storage: null, items: [] };
    return { signedIn: true, pinSet: !!j.pinSet, lockedUntil: j.lockedUntil ?? null, unlocked: !!j.unlocked, timeoutMinutes: Number(j.timeoutMinutes) || 5, vault: !!j.vault, storage: j.storage ?? null, items: j.items ?? [] };
  } catch {
    return null;
  }
}

export async function privateAction<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<Answer<T>> {
  try {
    const r = await fetch(ENDPOINT, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body }) });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return { ok: true, data: j as T };
    return { ok: false, status: r.status, error: typeof j.error === "string" ? j.error : "Something went wrong. Try again.", reason: typeof j.reason === "string" ? j.reason : undefined, retryAfter: (j.retryAfter as string | null | undefined) ?? null };
  } catch {
    return { ok: false, status: 0, error: "You're offline. Try again when you're connected." };
  }
}

/** Lock this browser now. Fire-and-forget safe (sign-out, backgrounding): never awaited by anything critical. */
export function lockPrivateNow(): void {
  try {
    const body = JSON.stringify({ action: "lock" });
    if (typeof navigator !== "undefined" && navigator.sendBeacon?.(ENDPOINT, new Blob([body], { type: "application/json" }))) return;
    void fetch(ENDPOINT, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  } catch {
    /* nothing to do */
  }
}

/** The device-side picture caches of one download: the saved frame (IndexedDB) and the cached thumbnail (Cache Storage). */
async function wipeDevice(rec: { url: string; formatId: string; kind: MediaKind; thumbnail?: string | null }): Promise<void> {
  const key = mediaKey(rec.url, rec.formatId, rec.kind);
  await deleteMedia(key).catch(() => undefined);
  await deleteMedia(`thumb:${key}`).catch(() => undefined);
  if (rec.thumbnail && typeof caches !== "undefined") {
    await caches.open(HISTORY_THUMB_CACHE).then((c) => c.delete(rec.thumbnail!)).catch(() => undefined);
  }
}

/** sha256(url|formatId|kind), hex, first 48 — the same fingerprint the server sends while locked (and the vault's own). */
async function fingerprint(r: { url: string; formatId: string; kind: string }): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${r.url}|${r.formatId}|${r.kind}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}

/**
 * Items made private (here or on another device) leave THIS device: its list, its search, its saved file and pictures.
 * Matched by the server row id and by the one-way fingerprint — the server never sends a locked browser the link.
 */
export async function forgetPrivateLocally(items: PrivateItem[]): Promise<number> {
  if (!items.length) return 0;
  const ids = new Set(items.map((i) => i.id));
  const prints = new Set(items.map((i) => i.match));
  const local = getSnapshot();
  const hit = new Set<string>();
  for (const r of local) {
    const rid = remoteId(r.id);
    if ((rid && ids.has(rid)) || prints.has(await fingerprint(r))) hit.add(r.id);
  }
  if (!hit.size) return 0;
  const gone = forgetLocally((r) => hit.has(r.id));
  await Promise.all(gone.map((r) => wipeDevice(r)));
  return gone.length;
}

export type MoveResult = { ok: true; moved: number } | { ok: false; error: string; reason?: string };

/**
 * Move to Private. For each item, its file is saved to the member's private vault FIRST (already kept, this device's
 * copy, or fetched once); only once the server has marked the rows private are the device copy and pictures deleted. A file that can't be secured stops the move — nothing is ever left half-done.
 */
export async function moveToPrivate(records: DownloadRecord[], onProgress?: (done: number, total: number) => void): Promise<MoveResult> {
  const list = records.filter((r) => /^https?:\/\//.test(r.url));
  if (!list.length) return { ok: false, error: "Nothing to move." };
  let done = 0;
  // a file fetched during the move is handed to the Private memory store afterwards, never fetched again to open it
  const fetched = new Map<string, Blob>();
  for (const r of list) {
    /*
      Every private item is SAVED to the member's private server storage before it goes private (owner 2026-12-15: "it
      should save to the account and in server storage"), so opening it never fetches the original again. The vault
      may already keep it (downloaded signed in); else this device's copy goes up; else it is fetched once, through the
      same door as any download, and goes up. A file that can't be saved stops the move — nothing half-done.
    */
    const first = await privateAction<{ kept?: boolean; putUrl?: string }>("prepare", { url: r.url, formatId: r.formatId, kind: r.kind });
    if (!first.ok) return { ok: false, error: first.error, reason: first.reason };
    if (!first.data.kept) {
      let blob: Blob | null = await getMedia(mediaKey(r.url, r.formatId, r.kind)).catch(() => null);
      if (!blob) {
        const res = await fetchRecordMedia(r).catch(() => null);
        blob = res?.ok ? await res.blob().catch(() => null) : null;
      }
      if (!blob || blob.size === 0) return { ok: false, error: `Couldn't save "${r.title || "this item"}" to your Private storage — its original is no longer available.` };
      fetched.set(mediaKey(r.url, r.formatId, r.kind), blob);
      // asked again WITH the size: Free's 1 GB is checked before anything is uploaded
      const prep = await privateAction<{ kept?: boolean; putUrl?: string }>("prepare", { url: r.url, formatId: r.formatId, kind: r.kind, contentType: blob.type, size: blob.size });
      if (!prep.ok) return { ok: false, error: prep.error, reason: prep.reason };
      if (!prep.data.kept && prep.data.putUrl) {
        const put = await fetch(prep.data.putUrl, { method: "PUT", body: blob, headers: { "Content-Type": blob.type || "application/octet-stream" } }).catch(() => null);
        if (!put?.ok) return { ok: false, error: `Couldn't save "${r.title || "this item"}" to your Private storage. Check your connection and try again.` };
      }
    }
    onProgress?.(++done, list.length);
  }
  const res = await privateAction<{ moved?: { id: string; url: string; formatId: string; kind: string }[] }>("move", {
    items: list.map((r) => ({
      url: r.url,
      formatId: r.formatId,
      kind: r.kind,
      remoteId: remoteId(r.id),
      platform: r.platform,
      title: r.title || null,
      thumbnail: r.thumbnail,
      qualityLabel: r.qualityLabel,
      size: r.size ?? null,
    })),
  });
  if (!res.ok) return { ok: false, error: res.error, reason: res.reason };
  const moved = new Set(list.map((r) => r.id));
  const gone = forgetLocally((r) => moved.has(r.id));
  /*
    Warm the moment it is private (owner 2026-12-16): the copy this device already had — the file and its picture — goes
    into the Private MEMORY store before it is deleted from the device, so opening it never downloads it again.
  */
  await Promise.all(
    gone.map(async (r) => {
      const key = mediaKey(r.url, r.formatId, r.kind);
      const file = fetched.get(key) ?? (await getMedia(key).catch(() => null));
      if (file && file.size > 0) keepSessionMedia(key, file);
      const pic = await getMedia(`thumb:${key}`).catch(() => null);
      if (pic && pic.size > 0) keepSessionMedia(`thumb:${key}`, pic);
    }),
  );
  await Promise.all(gone.map((r) => wipeDevice(r)));
  return { ok: true, moved: gone.length };
}

/**
 * Fetch a private item into the Private MEMORY store ahead of a tap (owner 2026-12-16). From the member's own private
 * storage only — no worker, no daily-limit unit, never the original link — and one at a time (session-media.ts).
 */
export function warmPrivate(rec: Pick<DownloadRecord, "url" | "formatId" | "kind"> & { private?: boolean }): void {
  if (!rec.private || !/^https?:\/\//.test(rec.url)) return;
  warmSessionMedia(mediaKey(rec.url, rec.formatId, rec.kind), async (signal) => {
    const res = await fetchVaultCopy(rec, signal);
    return res ? await res.blob() : null;
  });
}

/** An unlocked private item as a History record (for the existing gallery and player), marked private. */
export function asRecord(i: PrivateItem): DownloadRecord | null {
  if (!i.url || !i.formatId || !i.platform) return null;
  const platform = i.platform as PlatformId;
  return {
    id: `private:${i.id}`,
    private: true,
    url: i.url,
    platform,
    platformName: PLATFORMS[platform]?.name ?? i.platform,
    title: i.title ?? "",
    thumbnail: i.thumbnail ?? null,
    formatId: i.formatId,
    kind: (i.kind ?? "video") as MediaKind,
    qualityLabel: i.qualityLabel ?? "",
    size: i.size ?? null,
    createdAt: i.createdAt ? new Date(i.createdAt).getTime() : Date.now(),
    favorite: false,
  };
}

export const privateRowId = (recordId: string): string | null => (recordId.startsWith("private:") ? recordId.slice(8) : null);

/** Unlock and return to normal History: the server row becomes normal, and the record is back in this device's list. */
export async function returnToHistory(records: DownloadRecord[]): Promise<Answer> {
  const ids = records.map((r) => privateRowId(r.id)).filter((x): x is string => !!x);
  if (!ids.length) return { ok: false, status: 400, error: "Nothing to move." };
  const res = await privateAction("unprivate", { ids });
  if (res.ok) for (const r of records) restoreLocally({ ...r, id: `remote:${privateRowId(r.id)}` });
  return res;
}

export async function deletePrivate(records: DownloadRecord[]): Promise<Answer> {
  const ids = records.map((r) => privateRowId(r.id)).filter((x): x is string => !!x);
  if (!ids.length) return { ok: false, status: 400, error: "Nothing to delete." };
  return privateAction("delete", { ids });
}
