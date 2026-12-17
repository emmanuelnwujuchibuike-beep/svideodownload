import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { APP_MEDIA_OFF_MESSAGE, appMediaSavingOn, toAppPreview } from "@/lib/downloads/app-media";
import { clientId, metadataLimiter } from "@/lib/rate-limit";
import { isBanned, requestIp } from "@/lib/security/app-bans";
import { metadataRequestSchema } from "@/lib/validation";
import { hasWorker, proxyToWorker } from "@/lib/worker";
import { getMetadata } from "@/server/extractors";
import type { VideoMetadata } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function OPTIONS() {
  return corsPreflight();
}

/**
 * POST /api/v1/app/media { url } — the native app's preview of a pasted link (Scan & Rewatch).
 * Signed-in members only, and only while the admin switch `app-media-saving` is ON; OFF answers 403
 * with the app's standing sentence. Same extraction as the website (the worker when there is one),
 * the same ban check and rate limit. Returns the title, thumbnail and formats — never a CDN address.
 */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to save media.");
  if (!(await appMediaSavingOn(user.id))) return fail("forbidden", APP_MEDIA_OFF_MESSAGE);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", "Send the link as JSON.");
  }
  const parsed = metadataRequestSchema.pick({ url: true }).safeParse(body);
  if (!parsed.success) return fail("validation_failed", parsed.error.issues[0]?.message ?? "That doesn't look like a link.");

  if (await isBanned({ userId: user.id, deviceId: null, fingerprint: null, ip: requestIp(request.headers), userAgent: request.headers.get("user-agent") })) {
    return fail("forbidden", "This account can't save media.");
  }
  const ip = clientId(request.headers);
  const { success } = await metadataLimiter.limit(ip);
  if (!success) return fail("rate_limited", "Too many links at once. Try again in a minute.");

  try {
    let meta: VideoMetadata;
    if (hasWorker) {
      const res = await proxyToWorker("/api/metadata", { url: parsed.data.url }, ip);
      const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: VideoMetadata; error?: string } | null;
      if (!res.ok || !json?.data) return fail(res.status === 429 ? "rate_limited" : "validation_failed", json?.error ?? "Couldn't read that link.");
      meta = json.data;
    } else {
      meta = await getMetadata(parsed.data.url);
    }
    if (meta.formats.length === 0) return fail("validation_failed", "No media found at that link.");
    return noStore(ok(toAppPreview(meta)));
  } catch {
    return fail("upstream_error", "Couldn't read that link right now. Try again.");
  }
}
