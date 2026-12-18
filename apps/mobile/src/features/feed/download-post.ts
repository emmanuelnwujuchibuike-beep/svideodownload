/**
 * Download a Frenz post to the phone's Photos, from the feed's ⋯ menu — the website's Download (POST
 * /api/posts/:id/download: the free daily allowance, the creator's watermark and the download count are all the
 * server's). The file passes through the cache and is removed once it is in Photos.
 */
import { FrenzsaveError } from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";

import { getApi } from "@/lib/api";

export type DownloadResult = { ok: true; remaining: number | null } | { ok: false; message: string; upgrade?: boolean };

export async function downloadPost(postId: string): Promise<DownloadResult> {
  const permission = await requestPermissionsAsync(true).catch(() => null);
  if (!permission?.granted) return { ok: false, message: "Allow Frenz to add to your Photos in Settings, then try again." };
  let file: File | null = null;
  try {
    const ticket = await getApi().authorizeDownload(postId);
    const safe = ticket.filename.replace(/[^\w.-]/g, "_").slice(-80) || `frenz-${postId}.mp4`;
    file = await File.downloadFileAsync(ticket.url, new File(Paths.cache, safe), { idempotent: true });
    await Asset.create(file.uri);
    return { ok: true, remaining: ticket.remaining };
  } catch (e) {
    const upgrade = e instanceof FrenzsaveError && (e.status === 402 || (e.details as { upgrade?: boolean } | undefined)?.upgrade === true);
    return { ok: false, upgrade, message: e instanceof FrenzsaveError && e.message ? e.message : "Couldn't download this post. Try again." };
  } finally {
    try {
      file?.delete();
    } catch {
      /* the cache is the OS's to clear */
    }
  }
}
