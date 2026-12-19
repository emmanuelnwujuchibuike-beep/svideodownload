import { after, NextResponse } from "next/server";

import { browserCorsHeaders, isBrowserDirectCall, trustedClientIp, userIdFromAccessToken } from "@/lib/downloads/browser-direct";
import { getMetadata } from "@/server/extractors";
import { ContentUnavailableError } from "@/server/extractors/types";
import { LINK_NOT_SERVABLE_MESSAGE } from "@/lib/downloads/failure-copy";
import { freeLimitHit, LIMIT_FETCH_MESSAGE } from "@/lib/downloads/free-limit-hit";
import { isBanned, requestIp } from "@/lib/security/app-bans";
import { BANNED_CODE, BANNED_MESSAGE } from "@/lib/security/ban-copy";
import { detectPlatform } from "@/lib/platforms";
import { metadataLimiter, clientId } from "@/lib/rate-limit";
import { parseTelegramUrl, telegramMtprotoConfigured } from "@/server/services/telegram-mtproto";
import { metadataRequestSchema } from "@/lib/validation";
import {
  hasWorker,
  proxyToWorker,
  rejectIfUnauthorizedWorker,
} from "@/lib/worker";
import { looksLikeWorkerOutage, reportWorkerOutage } from "@/lib/ops/worker-down-alert";
import { YtDlpError } from "@/server/services/ytdlp-service";
import type { ApiError } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(error: string, code: ApiError["code"], status: number) {
  return NextResponse.json<ApiError>({ error, code }, { status });
}

/**
 * The browser asks the WORKER directly (owner, 2026-10-08: no Vercel on the
 * download path) — a `text/plain` POST, so no preflight; `request.json()`
 * reads the body whatever its content type. The limiter keys on the IP the
 * edge saw, never on a header the browser wrote (lib/downloads/browser-direct.ts).
 * A call carrying the worker secret is the old server-to-server path, unchanged.
 */
export async function POST(request: Request) {
  const browser = isBrowserDirectCall(request);
  const res = await handle(request, browser);
  if (browser) for (const [k, v] of Object.entries(browserCorsHeaders(request))) res.headers.set(k, v);
  return res;
}

export function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: browserCorsHeaders(request) });
}

async function handle(request: Request, browser: boolean): Promise<Response> {
  if (!browser) {
    const unauthorized = rejectIfUnauthorizedWorker(request);
    if (unauthorized) return unauthorized;
  }

  const id = browser ? trustedClientIp(request.headers) : clientId(request.headers);
  const { success, reset } = await metadataLimiter.limit(id);
  if (!success) {
    return NextResponse.json<ApiError>(
      { error: "Too many requests. Please slow down.", code: "RATE_LIMITED" },
      { status: 429, headers: { "Retry-After": String(Math.ceil((reset - Date.now()) / 1000)) } },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request body.", "INVALID_URL", 400);
  }

  const parsed = metadataRequestSchema.safeParse(body);
  if (!parsed.success) {
    return fail(
      parsed.error.issues[0]?.message ?? "Invalid URL.",
      "INVALID_URL",
      400,
    );
  }

  /*
    🔴 A BANNED RATER CANNOT FETCH (0267, owner 2026-10-22). Checked before ANY work — the proxy hop,
    the extractor — against the in-memory ban index (no database trip; fails open). The account, the
    device id, the fingerprint, or this network address together with this browser.
  */
  {
    const { d, f, t } = parsed.data;
    const userId = t ? await userIdFromAccessToken(t).catch(() => null) : null;
    if (await isBanned({ userId, deviceId: d ?? null, fingerprint: f ?? null, ip: requestIp(request.headers), userAgent: request.headers.get("user-agent") })) {
      return fail(BANNED_MESSAGE, BANNED_CODE, 403);
    }
    /*
      🔴 A FREE ACCOUNT AT ITS LIMIT GETS NO PREVIEW (owner 2026-12-19). Before the proxy hop and the extractor: the
      account's and the phone's counters, on the server — clearing the browser or a new account on the phone changes
      nothing. The browser turns this into the Upgrade to Pro sheet, never an ad or a download.
    */
    if (userId) {
      const period = await freeLimitHit({ request, userId, device: d ?? null, fingerprint: f ?? null });
      if (period) return NextResponse.json({ error: LIMIT_FETCH_MESSAGE, code: "DOWNLOAD_LIMIT", period }, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
  }

  // Frontend role: the worker has yt-dlp for fallback extraction.
  if (hasWorker) {
    // the server (Railway) not answering emails the admin at once (lib/ops/worker-down-alert.ts, owner 2026-12-13)
    try {
      const res = await proxyToWorker("/api/metadata", parsed.data, id);
      if (looksLikeWorkerOutage(res)) after(() => reportWorkerOutage({ source: "preview", detail: `server answered ${res.status}` }));
      return res;
    } catch {
      after(() => reportWorkerOutage({ source: "preview", detail: "no answer from the server" }));
      // 503, not 502: Cloudflare replaces an origin 502 with its own HTML page,
      // which would hide this JSON from the browser entirely.
      return fail("Extraction service is unavailable.", "INTERNAL", 503);
    }
  }

  try {
    const data = await getMetadata(parsed.data.url);
    if (data.formats.length === 0) {
      return fail("No downloadable media found at that link.", "EXTRACTION_FAILED", 422);
    }
    return NextResponse.json({ ok: true, data });
  } catch (err) {
    // Telegram Stories / private channels: say WHY instead of the generic
    // "region-locked" — these need the authenticated MTProto connection, which
    // yt-dlp can't provide (so the chain fell through to here).
    if (detectPlatform(parsed.data.url).id === "telegram") {
      const ref = parseTelegramUrl(parsed.data.url);
      if (ref?.isStory || ref?.channelId) {
        return fail(
          telegramMtprotoConfigured()
            ? "Couldn't fetch this Telegram media — it may have expired, or the connected account can't see it."
            : "Telegram Stories and private channels need the authenticated Telegram connection set up on the server (TELEGRAM_API_ID / API_HASH / SESSION). Public channel posts — t.me/<channel>/<id> — work without it.",
          "EXTRACTION_FAILED",
          422,
        );
      }
      /*
        A PUBLIC post that is only text (owner report 2026-10-06, measured on
        production: t.me/durov/397, /402, /403 — text posts — answered
        500 "Something went wrong." while photo and video posts downloaded).
        That is a fact about the post, not a fault in the service.
      */
      return fail(
        "This Telegram post has no photo or video to download — it may be text only, or the media was removed.",
        "EXTRACTION_FAILED",
        422,
      );
    }
    /*
      The platform itself said the content is gone (a Snapchat 404 with its own
      page shell, for one). That is a fact about the link, and the member gets
      the fact — not the generic sentence, and not an upgrade that could not
      help: no plan downloads a deleted Snap.
    */
    if (err instanceof ContentUnavailableError) {
      return fail(err.userMessage, "EXTRACTION_FAILED", 422);
    }
    if (err instanceof YtDlpError) {
      if (err.code === "TIMEOUT") {
        return fail("The site took too long to respond.", "TIMEOUT", 504);
      }
      if (err.code === "NOT_INSTALLED") {
        return fail("Downloader is temporarily unavailable.", "INTERNAL", 503);
      }
      // Image-only post (e.g. a Pinterest image pin or Instagram photo) — make
      // the reason clear instead of implying it's private.
      if (
        err.stderr &&
        /no video (formats|could be found)|there'?s no video|image post/i.test(
          err.stderr,
        )
      ) {
        return fail(
          "This link looks like a photo, not a video — there's no video to download here.",
          "EXTRACTION_FAILED",
          422,
        );
      }
      // Owner, 2026-09-13: the old "may be private, region-locked… Instagram,
      // Facebook need cookies" sentence is gone. The copy lives in
      // lib/downloads/failure-copy.ts, next to the download card's 502 line.
      return fail(LINK_NOT_SERVABLE_MESSAGE, "EXTRACTION_FAILED", 422);
    }
    return fail("Something went wrong.", "INTERNAL", 500);
  }
}
