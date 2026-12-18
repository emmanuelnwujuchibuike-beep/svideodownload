import { getSessionUser } from "@/lib/api/authenticate";
import { checkDownloadQuota } from "@/lib/api/download-quota";
import { fail } from "@/lib/api/respond";
import { APP_MEDIA_OFF_MESSAGE, appMediaSavingOn } from "@/lib/downloads/app-media";
import { appDeviceHash, claimAppSave, FREE_SAVES_USED_UP, saveSubject } from "@/lib/downloads/app-free-saves";
import { capForDownload } from "@/lib/downloads/size-cap";
import { clientId } from "@/lib/rate-limit";
import { downloadRequestSchema } from "@/lib/validation";
import { hasWorker, proxyToWorker } from "@/lib/worker";
import { streamResolvedDownload } from "@/server/services/download-response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET /api/v1/app/media/file?url=&formatId=&kind=&t= — the file for the native app to save to the
 * phone's library. Signed-in (Bearer) members only, only while `app-media-saving` is ON, and charged
 * to the member's daily download limit exactly like the website (`t` is the app's id for this one
 * save, so a retry doesn't spend twice). Same size cap per plan. Streams the bytes.
 *
 * 0359 (owner 2026-12-18): only Pro / Business save freely; a free member has 5 free saves per account and phone
 * (lib/downloads/app-free-saves.ts). The free save is taken AFTER the daily limit says yes, so a refusal there
 * never spends one, and the same link + format retried is not a second save.
 */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to save media.");
  if (!(await appMediaSavingOn(user.id))) return fail("forbidden", APP_MEDIA_OFF_MESSAGE);

  const q = new URL(request.url).searchParams;
  const parsed = downloadRequestSchema.safeParse({ url: q.get("url"), formatId: q.get("formatId"), kind: q.get("kind") ?? undefined });
  if (!parsed.success) return fail("validation_failed", parsed.error.issues[0]?.message ?? "Invalid request.");
  const data = parsed.data;

  const ip = clientId(request.headers);
  const saveId = (q.get("t") ?? "").slice(0, 64) || null;
  const quota = await checkDownloadQuota(request, ip, saveId, null, `${data.url}|${data.formatId}|${data.kind}`, user.id, null, null);
  if (!quota.allowed) return fail("quota_exceeded", quota.period === "week" ? "You've reached this week's saving limit." : "You've reached today's saving limit.");

  const allowed = await claimAppSave(user.id, appDeviceHash(request), saveSubject(data.url, data.formatId, data.kind));
  if (!allowed.ok) return allowed.reason === "used_up" ? fail("upgrade_required", FREE_SAVES_USED_UP) : fail("unavailable", "Saving isn't available right now. Try again.");

  const maxBytes = capForDownload(quota.plan, data.url);
  try {
    return hasWorker ? await proxyToWorker("/api/download", data, ip, { maxBytes }) : await streamResolvedDownload(data, false, {}, maxBytes, null);
  } catch {
    return fail("unavailable", "Saving isn't available right now. Try again.");
  }
}
