/**
 * Where History's viewer plays a save from.
 *
 * 1. The copy in Photos, by the id kept when it was saved. Saving only asks for "add to Photos", which can't read
 *    anything back, so the first play asks iOS for read access. Even "Limited" access includes everything Frenz itself
 *    added, so the person never has to share the rest of their library.
 * 2. Otherwise (refused, deleted from Photos, or saved before ids were kept) the file comes from the server again,
 *    under its own save id so it is never counted as a new save. It is downloaded into the cache first: iOS's player
 *    can't play a streamed file whose server doesn't answer byte ranges, and that is what showed the crossed-out play
 *    icon (owner 2026-12-18). The cache copy is the OS's to clear; nothing is kept for good.
 */
import { File, Paths } from "expo-file-system";
import { Asset, getPermissionsAsync, requestPermissionsAsync } from "expo-media-library";

import { getApi } from "@/lib/api";

import type { HistoryRecord } from "./history-state";

export type MediaSource = { uri: string; headers?: Record<string, string> };

/** Read access to Photos: what's already granted, else one ask (never again once refused). */
export async function canReadPhotos(): Promise<boolean> {
  try {
    const now = await getPermissionsAsync(false);
    if (now.granted) return true;
    if (!now.canAskAgain) return false;
    return (await requestPermissionsAsync(false)).granted;
  } catch {
    return false;
  }
}

async function fromPhotos(assetId: string): Promise<MediaSource | null> {
  if (!(await canReadPhotos())) return null;
  try {
    const uri = await new Asset(assetId).getUri();
    return uri ? { uri } : null;
  } catch {
    return null; // gone from Photos
  }
}

const EXT = { video: "mp4", audio: "m4a", image: "jpg" } as const;

/** The cache file for a record: its save id, with the extension its kind plays as. */
export function cacheNameFor(r: Pick<HistoryRecord, "id" | "saveId" | "kind">): string {
  return `frenz-h-${(r.saveId ?? r.id).replace(/[^a-z0-9-]/gi, "")}.${EXT[r.kind] ?? "mp4"}`;
}

async function fromServer(r: HistoryRecord): Promise<MediaSource> {
  const target = new File(Paths.cache, cacheNameFor(r));
  if (target.exists && (target.size ?? 0) > 0) return { uri: target.uri };
  const api = getApi();
  const [token, device] = await Promise.all([api.bearerToken(), api.deviceId()]);
  const file = await File.downloadFileAsync(api.mediaFileUrl({ url: r.url, formatId: r.formatId, kind: r.kind, saveId: r.saveId ?? r.id }), target, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(device ? { "X-Frenz-Device": device } : {}) },
    idempotent: true,
  });
  return { uri: file.uri };
}

/** `fromServerOnly` after the Photos copy wouldn't play: fetch the server's copy instead. */
export async function mediaSourceFor(r: HistoryRecord, fromServerOnly = false): Promise<MediaSource> {
  if (r.assetId && !fromServerOnly) {
    const local = await fromPhotos(r.assetId);
    if (local) return local;
  }
  return fromServer(r);
}
