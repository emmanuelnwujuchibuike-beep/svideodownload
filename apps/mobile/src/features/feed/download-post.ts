/**
 * Download a Frenz post to the phone's Photos, from the feed's ⋯ menu — the website's Download (POST
 * /api/posts/:id/download: the creator's watermark and the download count are the server's; 0365: in the app a free
 * member's download is one of the app's monthly saves after a reward ad, not the website's daily allowance). The file passes through the cache and is removed once
 * it is in Photos.
 */
import { FrenzsaveError } from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { Platform } from "react-native";

import { requestReward } from "@/features/rewards/reward-gate";
import { getApi } from "@/lib/api";

export type DownloadResult = { ok: true; remaining: number | null } | { ok: false; message: string; upgrade?: boolean; cancelled?: boolean };

export async function downloadPost(postId: string, router: { push(href: "/reward-ad"): void }): Promise<DownloadResult> {
  const permission = await requestPermissionsAsync(true).catch(() => null);
  if (!permission?.granted) return { ok: false, message: "Allow Frenz to add to your Photos in Settings, then try again." };
  // 0365: in the app a free member's post save is one of the app's monthly saves, after a short reward ad
  const gate = await requestReward(1, router);
  if (!gate.ok) return "message" in gate ? { ok: false, message: gate.message } : { ok: false, message: "", cancelled: true };
  let file: File | null = null;
  try {
    const ticket = await getApi().authorizeDownload(postId, { reward: gate.reward });
    const safe = ticket.filename.replace(/[^\w.-]/g, "_").slice(-80) || `frenz-${postId}.mp4`;
    file = await File.downloadFileAsync(ticket.url, new File(Paths.cache, safe), { idempotent: true });
    await Asset.create(file.uri);
    return { ok: true, remaining: ticket.remaining };
  } catch (e) {
    // the iPhone app never pitches an upgrade (App Store 3.1.1): the server's sentence only
    const upgrade = Platform.OS !== "ios" && e instanceof FrenzsaveError && (e.details as { upgrade?: boolean } | undefined)?.upgrade === true;
    return { ok: false, upgrade, message: e instanceof FrenzsaveError && e.message ? e.message : "Couldn't download this post. Try again." };
  } finally {
    try {
      file?.delete();
    } catch {
      /* the cache is the OS's to clear */
    }
  }
}
