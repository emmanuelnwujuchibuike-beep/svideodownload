/**
 * Saving a link's chosen items to the phone's Photos, one after another — shared by Scan & Rewatch's single link and
 * its Multiple links (app/multi-save.tsx). Each file comes from GET /api/v1/app/media/file with the app's sign-in and
 * install id, so every one is charged to the member's own limit (0359: Pro, or the free saves of this account and
 * phone); a refusal stops the rest. Every item lands in History with its Photos id (owner 2026-12-18).
 */
import type { AppMediaPreview } from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";

import type { HistoryRecord } from "@/features/history/history-state";
import { history } from "@/features/history/store";
import { getApi } from "@/lib/api";

import { MESSAGES } from "./link-check";
import { batchLabel, fileNameFor, saveErrorMessage, saveProgress, type SaveFormat, type SaveProgress } from "./save-plan";

export function historyRecord(
  url: string,
  preview: AppMediaPreview,
  format: {
    formatId: string;
    kind: "video" | "audio" | "image";
    label: string;
  },
  status: "saved" | "failed",
  error: string | null = null,
  saved: { saveId: string; assetId: string | null } | null = null,
): HistoryRecord {
  return {
    id: saved?.saveId ?? newSaveId(),
    saveId: saved?.saveId ?? null,
    assetId: saved?.assetId ?? null,
    creatorName: preview.creator ?? null,
    creatorHandle: preview.creatorHandle ?? null,
    creatorAvatar: preview.creatorAvatar ?? null,
    url,
    formatId: format.formatId,
    kind: format.kind,
    title: preview.title,
    platformName: preview.platformName,
    thumbnail: preview.thumbnail,
    label: format.label,
    savedAt: new Date().toISOString(),
    status,
    error,
    favorite: false,
    private: false,
  };
}

export function newSaveId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}


export interface SaveOutcome {
  saved: number;
  /** Why it stopped, when it did. `thirdParty`: the admin switch is off again; `outOfSaves`: the free saves ran out (402). */
  failure: { message: string; thirdParty: boolean; outOfSaves: boolean } | null;
}

/** Saves `items` of one link; `onProgress` gets the share of THIS link done (0–1, or null while unknown) and a label. */
export async function saveLinkItems(
  url: string,
  preview: AppMediaPreview,
  items: SaveFormat[],
  onProgress: (p: SaveProgress) => void,
  permissionAsked = false,
  /** 0365: the granted reward session (features/rewards/reward-gate.ts) — one file of it is spent per item saved */
  reward: string | null = null,
): Promise<SaveOutcome> {
  if (items.length === 0) return { saved: 0, failure: { message: "No media found at that link.", thirdParty: false, outOfSaves: false } };
  onProgress({ fraction: null, label: batchLabel(0, items.length, "Starting…") });
  if (!permissionAsked) {
    const permission = await requestPermissionsAsync(true).catch(() => null);
    if (!permission?.granted) return { saved: 0, failure: { message: "Allow Frenz to add to your Photos in Settings, then try again.", thirdParty: false, outOfSaves: false } };
  }
  const api = getApi();
  const [token, device] = await Promise.all([api.bearerToken(), api.deviceId()]);
  let saved = 0;
  for (const [i, format] of items.entries()) {
    const saveId = newSaveId();
    const itemPreview = items.length > 1 ? { ...preview, title: `${preview.title || "Untitled"} · ${i + 1}`, thumbnail: format.thumbnail ?? preview.thumbnail } : preview;
    let file: File | null = null;
    let lastLabel = "";
    try {
      file = await File.downloadFileAsync(
        api.mediaFileUrl({ url, formatId: format.formatId, kind: format.kind, saveId, reward }),
        new File(Paths.cache, fileNameFor(saveId, format)),
        {
          headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(device ? { "X-Frenz-Device": device } : {}) },
          idempotent: true,
          // Real progress from the bytes arriving; the label only changes when the whole percent (or MB) does.
          onProgress: ({ bytesWritten, totalBytes }) => {
            const p = saveProgress(bytesWritten, totalBytes, format.filesize);
            const label = batchLabel(i, items.length, p.label);
            if (label === lastLabel) return;
            lastLabel = label;
            // the bar covers the whole link: finished items plus this one's share
            onProgress({ fraction: p.fraction === null ? null : (i + p.fraction) / items.length, label });
          },
        },
      );
      onProgress({ fraction: (i + 1) / items.length, label: batchLabel(i, items.length, "Adding to your Photos…") });
      const asset = await Asset.create(file.uri);
      saved += 1;
      // History keeps the Photos copy's id so it can play it (owner 2026-12-18), never a second copy of the file.
      history.add(historyRecord(url, itemPreview, format, "saved", null, { saveId, assetId: asset.id }));
    } catch (e) {
      const message = saveErrorMessage(e);
      if (message === MESSAGES.thirdParty) return { saved, failure: { message, thirdParty: true, outOfSaves: false } };
      history.add(historyRecord(url, itemPreview, format, "failed", message));
      return { saved, failure: { message, thirdParty: false, outOfSaves: /\b402\b/.test(e instanceof Error ? e.message : "") } };
    } finally {
      try {
        file?.delete();
      } catch {
        /* the cache copy is the system's to clear */
      }
    }
  }
  return { saved, failure: null };
}
