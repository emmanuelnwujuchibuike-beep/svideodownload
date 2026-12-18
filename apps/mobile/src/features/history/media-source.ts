/**
 * Where History's viewer plays a save from: the copy in Photos, by the id kept when it was saved (no second copy of
 * the file is ever kept). A save from before that, or one deleted from Photos, plays from the server again, under its
 * own save id, so it is never counted as a new save.
 */
import { Asset } from "expo-media-library";

import { getApi } from "@/lib/api";

import type { HistoryRecord } from "./history-state";

export type MediaSource = { uri: string; headers?: Record<string, string> };

export async function mediaSourceFor(r: HistoryRecord): Promise<MediaSource> {
  if (r.assetId) {
    try {
      const uri = await new Asset(r.assetId).getUri();
      if (uri) return { uri };
    } catch {
      /* gone from Photos, or Photos access was turned off: play it from the server */
    }
  }
  const api = getApi();
  const [token, device] = await Promise.all([api.bearerToken(), api.deviceId()]);
  return {
    uri: api.mediaFileUrl({ url: r.url, formatId: r.formatId, kind: r.kind, saveId: r.saveId ?? r.id }),
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(device ? { "X-Frenz-Device": device } : {}) },
  };
}
