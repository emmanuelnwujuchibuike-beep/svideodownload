import { getSessionUser } from "@/lib/api/authenticate";
import { appDeviceHash, claimAppSave, isAppClient, REWARD_REQUIRED_MESSAGE, saveSubject, savesUsedUpMessage } from "@/lib/downloads/app-free-saves";
import { getUserPlan } from "@/lib/monetization/plan";
import { alreadyCounted, clientId, consumeDaily } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { getBuiltInWallpaper, sourceFor, type WallpaperSize } from "@/lib/wallpapers";
import {
  planCanDownloadProWallpaper,
  WALLPAPER_PRO_ONLY_MESSAGE,
  wallpaperDailyLimit,
  wallpaperLimitMessage,
} from "@/lib/wallpapers-limits";
import { recordWallpaperDownload, wallpaperImageUrl } from "@/lib/wallpapers-server";

export const runtime = "nodejs";

/**
 * GET /api/wallpaper?id=<id>[&size=thumb|full][&dl=1]
 *
 * Streams a wallpaper's bytes from our side, so display needs no CSP exception
 * and the in-app download needs no CORS. Immutable-cached, so the CDN serves it
 * after the first fetch. `dl=1` adds a download filename and counts the download.
 *
 * Handles both kinds of wallpaper: the built-in placeholders (proxied from their
 * upstream) and the real, admin- or member-published ones (proxied from the
 * public bucket, so a download still arrives with a filename rather than opening
 * in a tab).
 */
const IMMUTABLE = "public, max-age=31536000, immutable";

/**
 * The daily wallpaper allowance, enforced (owner, 2026-08-09: "free users can
 * only download 5 wallpapers a day, so reward ad won't be spamming and break
 * AdSense reward ad policy").
 *
 * ── Why it is enforced HERE ───────────────────────────────────────────────────
 * This route is the single door every wallpaper download goes through — the
 * built-in placeholders and the uploaded library both resolve to
 * `/api/wallpaper?id=…&dl=1`. One door means one gate; a check in the viewer and
 * another in the grid would be two rules to keep in step and neither would stop
 * anyone who opened the URL directly.
 *
 * And it has to be server-side. The limit protects a rewarded ad that pays real
 * money and lives under a policy about how often it may be shown: a client-side
 * count is a suggestion, and this one is worth more than a suggestion.
 *
 * ── The `t` receipt ───────────────────────────────────────────────────────────
 * Same idea as the video download quota: a retry of the SAME download rides on
 * the unit its first attempt already paid for. Without it, one flaky transfer
 * costs a free member most of their day — which is precisely the failure that
 * took the video downloads out this morning.
 *
 * Returns null to proceed, or a 429 whose body is a sentence a person can read.
 */
async function enforceWallpaperAllowance(
  request: Request,
  downloadId: string | null,
  /** The wallpaper id — binds the receipt to THIS wallpaper (2026-10-06). */
  wallpaperId: string,
  /** Admin-uploaded — downloads on Pro and above only (owner, 2026-10-18). */
  proOnly: boolean,
): Promise<{ denied: Response | null; userId: string | null }> {
  let userId: string | null = null;
  // The native app saves with its Bearer token (Wallpapers in the app, 2026-12-19) — same allowance, same Pro rule.
  if (/^Bearer\s+\S/i.test(request.headers.get("authorization") ?? "")) {
    userId = (await getSessionUser(request))?.id ?? null;
  } else if ((request.headers.get("cookie") ?? "").includes("-auth-token")) {
    // Skip the Supabase round-trip when there is plainly no session — this
    // endpoint is anonymous-heavy and that lookup is the slowest thing in it.
    try {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      userId = user?.id ?? null;
    } catch {
      /* treat as anonymous */
    }
  }

  // owner 2026-12-19: "App should never allow users download without sign in"
  const app = isAppClient(request);
  if (app && !userId) {
    return { denied: new Response(JSON.stringify({ error: "Sign in to save wallpapers.", code: "SIGN_IN_REQUIRED" }), { status: 401, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }), userId };
  }

  const plan = await getUserPlan(userId);
  // The iPhone app sells nothing (App Store 3.1.1): its refusals say what happened, never where to upgrade.
  const ios = request.headers.get("x-client") === "ios";
  // Checked before the allowance so a refused Pro wallpaper never spends a free unit.
  if (proOnly && !planCanDownloadProWallpaper(plan)) {
    return {
      denied: new Response(JSON.stringify({ error: ios ? "This wallpaper can't be saved here." : WALLPAPER_PRO_ONLY_MESSAGE, code: "PRO_REQUIRED" }), {
        status: 403,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }),
      userId,
    };
  }

  const limit = wallpaperDailyLimit(plan);
  if (limit === 0) return { denied: null, userId }; // Pro / Business — no cap, no ad.

  // 0365: in the app a free member's wallpaper is one of the APP's monthly saves and spends a reward ad (`r`), like any save.
  if (app && userId) {
    const v = await claimAppSave(userId, appDeviceHash(request), saveSubject(`wallpaper:${wallpaperId}`, "full", "image"), new URL(request.url).searchParams.get("r"));
    if (v.ok) return { denied: null, userId };
    const [status, error, code] =
      v.reason === "used_up"
        ? [402, savesUsedUpMessage(v.limit ?? 0, v.resetsAt ?? new Date().toISOString(), request.headers.get("x-client")), "SAVES_USED_UP"]
        : v.reason === "reward_required"
          ? [402, REWARD_REQUIRED_MESSAGE, "REWARD_REQUIRED"]
          : [503, "Saving isn't available right now. Try again.", "UNAVAILABLE"];
    return { denied: new Response(JSON.stringify({ error, code }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }), userId };
  }

  const key = userId ? `wp:u:${userId}` : `wp:ip:${clientId(request.headers)}`;
  // Bound to the wallpaper and limited to a retry's worth of rides — one paid id
  // cannot be replayed for other wallpapers (see alreadyCounted, 2026-10-06).
  const receipt = downloadId ? `${key}:${downloadId}:${wallpaperId}` : undefined;
  if (receipt && (await alreadyCounted(receipt, 3))) return { denied: null, userId };

  const r = await consumeDaily(key, limit, receipt);
  if (r.allowed) return { denied: null, userId };

  return {
    denied: new Response(JSON.stringify({ error: ios ? `That's your ${limit} free wallpapers for today. The count resets at midnight UTC.` : wallpaperLimitMessage(limit), code: "RATE_LIMITED", limit }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": "3600", "Cache-Control": "no-store" },
    }),
    userId,
  };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id") || "";
  if (!id) return new Response("Not found", { status: 404 });

  const isDownload = params.get("dl") === "1";

  /*
    Only a DOWNLOAD is metered. Viewing costs nothing: the grid and the reels
    viewer fetch the same route for their pixels, and charging someone for
    scrolling past a wallpaper would burn a free member's whole day in one flick.
  */
  /* Carried out of the allowance check so the download can be attributed to a
     member in the admin's activity feed — the check already resolves the
     session, and doing it twice would be a second Supabase round-trip on the
     hottest path in this route. */
  // Built-ins keep their thumb/full split; a real wallpaper has one stored
  // image and its own thumbnail, so `size` doesn't apply to it. Resolved BEFORE
  // the gate, because whether it is Pro-only comes from its row.
  const builtIn = getBuiltInWallpaper(id);
  let upstreamUrl: string;
  let name: string;
  let proOnly = false;
  if (builtIn) {
    const size: WallpaperSize = params.get("size") === "full" ? "full" : "thumb";
    upstreamUrl = sourceFor(id, size);
    name = builtIn.name;
  } else {
    const found = await wallpaperImageUrl(id);
    if (!found) return new Response("Not found", { status: 404 });
    upstreamUrl = found.url;
    name = found.name;
    proOnly = found.proOnly;
  }

  let viewerId: string | null = null;
  if (isDownload) {
    const downloadId = (params.get("t") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || null;
    const { denied, userId } = await enforceWallpaperAllowance(request, downloadId, id, proOnly);
    viewerId = userId;
    if (denied) return denied;
  }

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, { redirect: "follow" });
  } catch {
    return new Response("Upstream error", { status: 502 });
  }
  if (!upstream.ok || !upstream.body) return new Response("Upstream error", { status: 502 });

  const contentType = upstream.headers.get("content-type") || "image/jpeg";
  // A Pro download is per-viewer: an edge-cached copy would hand the file to the
  // next Free visitor who requests the same URL without passing the gate.
  const cacheControl = isDownload && proOnly ? "private, no-store" : IMMUTABLE;
  const headers = new Headers({ "Content-Type": contentType, "Cache-Control": cacheControl });
  const len = upstream.headers.get("content-length");
  if (len) headers.set("Content-Length", len);
  if (isDownload) {
    const safe = name.replace(/[^\w.\- ]+/g, "_");
    const ext = contentType.includes("png") ? "png" : contentType.includes("webp") ? "webp" : "jpg";
    headers.set("Content-Disposition", `attachment; filename="frenz-wallpaper-${safe}.${ext}"`);
    // Fire-and-forget: a counter write must never delay or fail the bytes.
    // `name` and `viewerId` are what make the row legible in admin activity —
    // "Wallpaper" with no title and no actor is a log entry nobody can act on.
    void recordWallpaperDownload(id, { userId: viewerId, name });
  }
  return new Response(upstream.body, { status: 200, headers });
}
