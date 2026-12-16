import { after, NextResponse } from "next/server";

import { checkDownloadQuota, isInternalWorkerCall } from "@/lib/api/download-quota";
import { deviceParam } from "@/lib/downloads/guest-pass";
import { recordLimitHit } from "@/lib/downloads/limit-alerts";
import { deviceTimeZone, limitRegion } from "@/lib/geo/limit-region";
import { visitorLocation } from "@/lib/geo/visitor-location";
import { browserCorsHeaders, isBrowserDirectCall, readTextJson, trustedClientIp, userIdFromAccessToken } from "@/lib/downloads/browser-direct";
import { capForDownload, capFromHeader, capToHeader, MAX_BYTES_HEADER, maxDownloadBytes, maxDownloadBytesFor } from "@/lib/downloads/size-cap";
import { directDownloadsEnabled, directWorkerBase, mintDirectTicket } from "@/lib/downloads/direct-ticket";
import { RewardError, redeemRewardItem } from "@/lib/monetization/reward-sessions";
import { downloadLimiter, clientId } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { downloadRequestSchema, type DownloadRequest } from "@/lib/validation";
import {
  hasWorker,
  proxyToWorker,
  rejectIfUnauthorizedWorker,
  WORKER_SECRET,
} from "@/lib/worker";
import { downloadRecordKey, RECORD_ONCE_TTL_SECONDS } from "@/lib/downloads/record-once";
import { firstSighting } from "@/lib/rate-limit";
import { looksLikeWorkerOutage, reportWorkerOutage } from "@/lib/ops/worker-down-alert";
import { recordDownloadEvent } from "@/server/services/analytics";
import { streamResolvedDownload } from "@/server/services/download-response";
import { vaultEnabled, vaultKey } from "@/lib/vault/vault";
import type { ApiError } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel caps serverless function duration at the plan maximum (300s on Hobby).
// On the Docker worker there is no ceiling and this hint is ignored.
export const maxDuration = 300;

/** The guest lock's sentence — the client keys the sign-in sheet off its start (features/downloads/manager.ts). */
// owner 2026-12-05: a guest is only told to sign in — never a limit, never "today"
const GUEST_SIGN_IN_MESSAGE = "Sign in to keep downloading.";

function fail(error: string, code: ApiError["code"], status: number) {
  return NextResponse.json<ApiError>({ error, code }, { status });
}

/**
 * Enforces the per-plan DAILY download cap for genuine end-user requests.
 * Returns a 429 response when the cap is hit, or null to proceed. Internal
 * worker-proxied calls are skipped (the frontend already counted them).
 */
async function enforceDailyCap(
  request: Request,
  clientIp: string,
  /** The client's stable id for this download — see `checkDownloadQuota`. */
  downloadId?: string | null,
  /** The batch this file belongs to, when it belongs to one. One charge per batch. */
  batchId?: string | null,
  /** What is being downloaded — binds the retry receipt to it (2026-10-06). */
  data?: DownloadRequest,
  /** Identity the route already verified (browser-direct calls); undefined = the cookie. */
  knownUserId?: string | null,
  /** The device id the client sent (`d`) — the guest lock's second key. */
  device?: string | null,
  /** The device's fingerprint (`f`). */
  fingerprint?: string | null,
): Promise<{ denied: Response | null; maxBytes: number; rode?: boolean }> {
  /*
    The worker learns the caller's size cap from the trusted proxy (it carries
    the worker secret); without the header it applies the free cap.
  */
  if (isInternalWorkerCall(request)) return { denied: null, maxBytes: capFromHeader(request.headers.get(MAX_BYTES_HEADER)) };
  const subject = data ? `${data.url}|${data.formatId}|${data.kind}` : null;
  const quota = await checkDownloadQuota(request, clientIp, downloadId, batchId, subject, knownUserId, device, fingerprint);
  // Owner, 2026-10-06: files of 200 MB and over are for Pro / Business only.
  // …and a Telegram source has its own ceiling on every path (lib/downloads/size-cap.ts).
  const maxBytes = data
    ? capForDownload(quota.plan, data.url)
    : maxDownloadBytesFor(quota.plan);
  if (quota.allowed) return { denied: null, maxBytes, rode: quota.rode };
  /*
    Owner 2026-12-01: every refusal is shown in Admin → Live activity, and pushed to the admins once per person per limit
    per day — who, which limit, the link, the country. After the response: never slows or changes the refusal itself.
  */
  const region = limitRegion(request.headers);
  const place = visitorLocation(request.headers);
  const hit = {
    userId: quota.userId ?? null,
    plan: quota.plan,
    period: quota.signIn ? ("sign_in" as const) : (quota.period ?? "day"),
    limit: quota.signIn ? null : quota.limit,
    link: data?.url ?? null,
    country: region.country,
    shared: !!quota.shared,
    device: device ?? null,
    // owner 2026-12-01: the full who / where / device picture in Live activity
    fingerprint: fingerprint ?? null,
    ipCountry: region.ipCountry || null,
    region: place.region,
    city: place.city,
    vpnSuspected: region.vpnSuspected,
    timeZone: deviceTimeZone(request.headers),
    ip: clientIp || null,
    userAgent: request.headers.get("user-agent"),
  };
  after(() => recordLimitHit(hit));
  /*
    A guest's one download of the day is used (owner, 2026-11-29). 401 + SIGN_IN_REQUIRED: never retried
    (retry-policy.ts), and the download manager opens the guest sign-in sheet on it (manager.ts).
  */
  if (quota.signIn) {
    return { denied: NextResponse.json<ApiError>({ error: GUEST_SIGN_IN_MESSAGE, code: "SIGN_IN_REQUIRED" }, { status: 401, headers: { "Cache-Control": "no-store" } }), maxBytes };
  }
  const denied = NextResponse.json<ApiError>(
    {
      error:
        quota.plan === "free"
          ? // owner, 2026-10-31: straight — no "sign up or upgrade". The client adds the Upgrade to Pro button (manager.ts)
            // owner 2026-12-01: the weekly cap names the week
            quota.period === "week"
            // owner 2026-12-16: free limits count per phone, so they say so — "on this device"
            ? `Weekly limit reached on this device. Upgrade to Pro to continue.`
            : `Daily limit reached on this device. Upgrade to Pro to continue.`
          : `Daily limit reached (${quota.limit}/day on the ${quota.plan} plan).`,
      code: "RATE_LIMITED",
    },
    { status: 429, headers: { "Retry-After": quota.period === "week" ? "86400" : "3600" } },
  );
  return { denied, maxBytes };
}

let vaultOffLogged = false;

/** Shared core: rate-limit, proxy-or-resolve, stream the file as an attachment. */
async function processDownload(
  data: DownloadRequest,
  clientIp: string,
  /*
    Whether the CLIENT can decode HEVC (lib/media/hevc-support.ts). Threaded
    through as a plain flag rather than read from the Request here, because both
    entry points below already have the request and this function does not.
    Only ever WIDENS what may be streamed raw, and only for HEVC.
  */
  clientPlaysHevc = false,
  /*
    The caller asked for a TICKET instead of the bytes (`direct=1`, sent only
    by the download manager, which knows how to use one). Honoured only when
    the switch is on — see lib/downloads/direct-ticket.ts.
  */
  wantsDirect = false,
  /** The caller's size cap (lib/downloads/size-cap.ts) — Infinity for paid plans. */
  maxBytes: number = maxDownloadBytes(),
  /** CORS headers for a browser-direct call (lib/downloads/browser-direct.ts). */
  extraHeaders: Record<string, string> = {},
  /*
    How this call is logged (owner, 2026-10-31: one anonymous download showed several rows). `internal` = Vercel
    proxying to the worker, which Vercel already logged; `downloadId` = the client's stable id, so a retry or a
    fallback of the same download is not logged again (lib/downloads/record-once.ts).
  */
  /*
    `member`: a signed-in member is downloading (owner, 2026-11-05: the live activity's downloads were wrong). Their
    history sync writes the download WITH their account (features/history/sync.ts), so the row written here — always
    without a user — was a second copy: every member download counted twice and showed as "Anonymous". Guests only now.
  */
  recordAs: { internal: boolean; downloadId: string | null; member?: boolean; rode?: boolean; vaultUserId?: string | null } = { internal: false, downloadId: null },
): Promise<Response> {
  /*
    The per-minute burst limiter guards against a flood of NEW downloads. The other files of a link already paid for
    (a 20-snap Story saved snap by snap) are one download, so they don't spend it (owner, 2026-11-28).
  */
  const { success, reset } = recordAs.rode ? { success: true, reset: 0 } : await downloadLimiter.limit(clientIp);
  if (!success) {
    return NextResponse.json<ApiError>(
      { error: "Too many downloads. Please wait a moment.", code: "RATE_LIMITED" },
      { status: 429, headers: { ...extraHeaders, "Retry-After": String(Math.ceil((reset - Date.now()) / 1000)) } },
    );
  }

  // Record the download for admin stats (best-effort, fire-and-forget) — once per download, not once per attempt.
  if (!recordAs.internal && !recordAs.member) {
    const key = downloadRecordKey(recordAs.downloadId, data);
    // after(): the platform keeps the function alive until the row is written — a bare void promise can be frozen with
    // the response (the same loss the view counter had, 2026-11-05)
    after(async () => {
      if (!key || (await firstSighting(key, RECORD_ONCE_TTL_SECONDS))) await recordDownloadEvent(data.url, data.kind, data.title);
    });
  }

  // Frontend role: forward the heavy work to the worker (which has yt-dlp/ffmpeg).
  if (hasWorker) {
    /*
      🔴 FOT brief (owner, 2026-10-06): every check above has run — rate limit,
      and in the callers the daily quota and reward redemption. What is left is
      only moving bytes, which Vercel adds nothing to. Hand the browser a signed
      ticket and let it fetch from the worker itself.
    */
    if (wantsDirect && directDownloadsEnabled()) {
      const { ticket, expiresAt } = mintDirectTicket({ data, hevc: clientPlaysHevc, ip: clientIp, maxBytes: capToHeader(maxBytes) }, WORKER_SECRET);
      return NextResponse.json(
        { url: `${directWorkerBase()}/api/download/direct?ticket=${encodeURIComponent(ticket)}`, expiresAt },
        { headers: { "Cache-Control": "no-store", "x-frenz-direct": "1" } },
      );
    }
    // the server (Railway) not answering emails the admin at once (lib/ops/worker-down-alert.ts, owner 2026-12-13)
    try {
      const res = await proxyToWorker("/api/download", data, clientIp, { maxBytes });
      if (looksLikeWorkerOutage(res)) after(() => reportWorkerOutage({ source: "download", detail: `server answered ${res.status}` }));
      return res;
    } catch {
      after(() => reportWorkerOutage({ source: "download", detail: "no answer from the server" }));
      /*
        🔴 503, NOT 502 — Cloudflare REPLACES a 502 from the origin with its own
        HTML "502: Bad gateway" page, so this JSON never reached the browser and
        the download card could not show its own failure copy. 503 passes
        through, which is what makes the sentence above visible at all.
        (The same rule is why `NOT_INSTALLED` answers 503 in download-response.ts.)
      */
      return fail("Download service is unavailable.", "INTERNAL", 503);
    }
  }

  /*
    A signed-in member's file is also kept in their vault (owner, 2026-12-14: "member should never have to download
    again, even snapchat") — only on the browser-direct door, the one that has verified who they are.
  */
  const vault = recordAs.vaultUserId && vaultEnabled() ? vaultKey(recordAs.vaultUserId, data.url, data.formatId, data.kind) : null;
  if (recordAs.vaultUserId && !vaultEnabled() && !vaultOffLogged) {
    vaultOffLogged = true;
    // once per server start: the worker needs R2_* and R2_PRIVATE_BUCKET for members' downloads to be kept
    console.warn("[vault] members' downloads are NOT being kept: private storage (R2_PRIVATE_BUCKET) is not configured on this server");
  }
  return streamResolvedDownload(data, clientPlaysHevc, extraHeaders, maxBytes, vault);
}

/** Untrusted id input → a Redis-key-safe id (see `t` / `b` in GET below). */
const idParam = (v: unknown): string | null => (typeof v === "string" ? v.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || null : null);

/**
 * The browser, straight to the worker (owner, 2026-10-08: no Vercel on the
 * download path). Every check the Vercel hop ran runs HERE: the per-IP limiter,
 * the daily cap and size cap (by the verified member, else the trusted IP),
 * and reward redemption — then the worker streams the file in the same
 * response. One request, where there used to be a ticket call AND this.
 * See lib/downloads/browser-direct.ts for the request shape.
 */
async function browserDirectDownload(request: Request): Promise<Response> {
  const cors = browserCorsHeaders(request);
  const refuse = (error: string, code: ApiError["code"], status: number, extra: Record<string, string> = {}) =>
    NextResponse.json<ApiError>({ error, code }, { status, headers: { ...cors, "Cache-Control": "no-store", ...extra } });

  const body = await readTextJson(request);
  if (!body) return refuse("Invalid request.", "INVALID_URL", 400);
  const clientIp = trustedClientIp(request.headers);
  const userId = await userIdFromAccessToken(body.accessToken);

  let data: DownloadRequest;
  const rewardToken = typeof body.rewardToken === "string" ? body.rewardToken.slice(0, 128) : null;
  if (rewardToken) {
    const itemIndex = Number.parseInt(String(body.itemIndex ?? "0"), 10);
    try {
      const item = await redeemRewardItem({ rewardSessionId: rewardToken, itemIndex: Number.isFinite(itemIndex) ? itemIndex : 0, userId, ip: clientIp });
      data = { url: item.url, formatId: item.formatId, kind: item.kind, title: item.title };
    } catch (e) {
      if (e instanceof RewardError) return refuse(e.message, e.code, e.code === "DAILY_LIMIT_REACHED" ? 429 : 400);
      return refuse("Couldn't authorize this download.", "DOWNLOAD_TOKEN_EXPIRED", 400);
    }
  } else {
    const parsed = downloadRequestSchema.safeParse({ url: body.url, formatId: body.formatId, kind: body.kind ?? "video", title: body.title ?? undefined });
    if (!parsed.success) return refuse(parsed.error.issues[0]?.message ?? "Invalid request.", "INVALID_URL", 400);
    data = parsed.data;
  }

  const { denied, maxBytes, rode } = await enforceDailyCap(request, clientIp, idParam(body.t), idParam(body.b), data, userId, deviceParam(body.d), deviceParam(body.f));
  if (denied) {
    for (const [k, v] of Object.entries(cors)) denied.headers.set(k, v);
    return denied;
  }
  return processDownload(data, clientIp, body.hevc === true, false, maxBytes, cors, { internal: false, downloadId: idParam(body.t), member: !!userId, rode, vaultUserId: userId });
}

/** Only a non-simple request would preflight; answered anyway, cheaply. */
export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: browserCorsHeaders(request) });
}

/** Programmatic JSON download (used by background fetches). */
export async function POST(request: Request) {
  if (isBrowserDirectCall(request)) return browserDirectDownload(request);
  const unauthorized = rejectIfUnauthorizedWorker(request);
  if (unauthorized) return unauthorized;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request body.", "INVALID_URL", 400);
  }

  const parsed = downloadRequestSchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Invalid request.", "INVALID_URL", 400);
  }

  const clientIp = clientId(request.headers);
  const { denied, maxBytes, rode } = await enforceDailyCap(request, clientIp, null, null, parsed.data);
  if (denied) return denied;

  return processDownload(parsed.data, clientIp, new URL(request.url).searchParams.get("hevc") === "1", false, maxBytes, {}, {
    internal: isInternalWorkerCall(request),
    downloadId: null,
    member: hasMemberCookie(request),
    rode,
  });
}

/**
 * Browser-navigable download. The client points a link at this URL so the
 * browser saves the file via its NATIVE download manager — essential on iOS
 * Safari, where programmatic blob downloads are silently ignored.
 */
export async function GET(request: Request) {
  const unauthorized = rejectIfUnauthorizedWorker(request);
  if (unauthorized) return unauthorized;

  const sp = new URL(request.url).searchParams;
  const clientIp = clientId(request.headers);

  /*
    Reward-gated HD/batch downloads carry a `rewardToken` (the reward session
    id) instead of a trusted `url`/`formatId`/`kind` — see
    lib/monetization/reward-sessions.ts. When present, `url`/`formatId`/`kind`/
    `title` are taken ENTIRELY from the server-stored session, never from the
    query string: that substitution is what makes it impossible to earn a
    reward for one quality/batch and redeem it against another.
  */
  const rewardToken = sp.get("rewardToken");
  let data: DownloadRequest;

  if (rewardToken) {
    const itemIndex = Number.parseInt(sp.get("itemIndex") ?? "0", 10);
    let userId: string | null = null;
    try {
      if (request.headers.get("cookie")?.includes("-auth-token")) {
        const supabase = await createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        userId = user?.id ?? null;
      }
    } catch {
      /* signed out */
    }

    try {
      const item = await redeemRewardItem({
        rewardSessionId: rewardToken,
        itemIndex: Number.isFinite(itemIndex) ? itemIndex : 0,
        userId,
        ip: clientIp,
      });
      data = { url: item.url, formatId: item.formatId, kind: item.kind, title: item.title };
    } catch (e) {
      if (e instanceof RewardError) {
        return fail(e.message, e.code, e.code === "DAILY_LIMIT_REACHED" ? 429 : 400);
      }
      return fail("Couldn't authorize this download.", "DOWNLOAD_TOKEN_EXPIRED", 400);
    }
  } else {
    const parsed = downloadRequestSchema.safeParse({
      url: sp.get("url") ?? undefined,
      formatId: sp.get("formatId") ?? undefined,
      kind: sp.get("kind") ?? "video",
      title: sp.get("title") ?? undefined,
    });
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid request.", "INVALID_URL", 400);
    }
    data = parsed.data;
  }

  /*
    `t` is the download manager's task id: stable across automatic retries of
    the SAME download, different for every new one, so a download costs one unit
    of the daily cap however many attempts it takes to deliver.

    Untrusted input, used only as part of a Redis key — length-capped and
    stripped to id characters. A caller cannot forge anyone else's receipt: the
    key it becomes is already scoped to their own user id or IP.
  */
  const downloadId = (sp.get("t") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || null;
  /*
    `b` — the batch this file belongs to. Sanitised identically to `t` and for
    the same reason: it is untrusted input used only as part of a Redis key,
    and the key it becomes is already scoped to the caller's own user id or IP,
    so a forged value can only ever collide with themselves.
  */
  const batchId = (sp.get("b") ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || null;
  const wantsDirect = sp.get("direct") === "1";
  const { denied, maxBytes, rode } = await enforceDailyCap(request, clientIp, downloadId, batchId, data, undefined, deviceParam(sp.get("d")), deviceParam(sp.get("f")));
  if (denied) return denied;

  return processDownload(data, clientIp, sp.get("hevc") === "1", wantsDirect, maxBytes, {}, {
    internal: isInternalWorkerCall(request),
    downloadId,
    member: hasMemberCookie(request),
    rode,
  });
}

/** A signed-in member's request (their session cookie) — their history sync records the download with their account. */
function hasMemberCookie(request: Request): boolean {
  return (request.headers.get("cookie") ?? "").includes("-auth-token");
}
