/**
 * Cloudflare Stream — adaptive-bitrate video for instant, TikTok-style playback.
 *
 * Stored files in R2 download the whole file before playing; Stream instead serves
 * HLS/DASH with automatic quality ladders and range-based startup, so a reel starts
 * almost immediately and adapts to the viewer's connection. A post that has a Stream
 * `uid` plays through {@link streamIframeUrl}/{@link streamHlsUrl}; anything without
 * one keeps using the plain R2/Supabase `<video src>` — so this is fully additive.
 *
 * Playback URLs are public and need no secrets. Uploading (creating a direct-upload
 * ticket, or pulling an existing R2 URL into Stream) uses the API token server-side.
 * See docs/INFRASTRUCTURE.md.
 */

// trim() — a trailing space/newline from copy-paste silently breaks the
// Authorization header and reads as "Authentication error" (seen in prod).
const ACCOUNT_ID = process.env.CF_STREAM_ACCOUNT_ID?.trim();
const API_TOKEN = process.env.CF_STREAM_API_TOKEN?.trim();

/** Is Cloudflare Stream provisioned (server-side upload/copy available)? */
export const hasStream = !!ACCOUNT_ID && !!API_TOKEN;

/** Cross-account iframe embed — adaptive bitrate, no customer code required. */
export function streamIframeUrl(uid: string): string {
  return `https://iframe.cloudflarestream.com/${encodeURIComponent(uid)}`;
}

/**
 * HLS manifest for a custom `<video>`/hls.js player. Needs the account's public
 * customer code (safe to expose) — `NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE`.
 */
export function streamHlsUrl(uid: string): string | null {
  const code = process.env.NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE;
  if (!code) return null;
  // `clientBandwidthHint` (Mbps): the rendition the player STARTS on (owner 2026-10-31: "play through streaming but not
  // reduce the quality when they watch it"). Without it Safari's own HLS — every iPhone — opens on a low rung and climbs;
  // with it the first segments are already the top rendition a good connection carries. A bad connection still steps down.
  return `https://customer-${code}.cloudflarestream.com/${encodeURIComponent(uid)}/manifest/video.m3u8?clientBandwidthHint=${START_BANDWIDTH_HINT_MBPS}`;
}

/** The starting bandwidth Stream assumes (Mbps) — high enough for its 1080p rendition. */
export const START_BANDWIDTH_HINT_MBPS = 10;

/** Auto-generated poster/thumbnail for a Stream video (public). */
export function streamThumbnailUrl(uid: string, opts: { time?: string } = {}): string | null {
  const code = process.env.NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE;
  if (!code) return null;
  const time = opts.time ?? "1s";
  return `https://customer-${code}.cloudflarestream.com/${encodeURIComponent(uid)}/thumbnails/thumbnail.jpg?time=${encodeURIComponent(time)}`;
}

const API_BASE = "https://api.cloudflare.com/client/v4";

export interface StreamHealth {
  /** Are the account id + token env vars present? */
  configured: boolean;
  /** Did a live call to the Stream API with the token succeed? */
  ok: boolean;
  latencyMs: number | null;
  /** Also confirms the public customer code (needed for HLS/thumbnails) is set. */
  customerCode: boolean;
  error?: string;
}

/**
 * Verifies Stream is reachable with the configured credentials — used by
 * /api/health so the token can be validated on the deployment where it's set
 * (the secret never leaves the server). Lists at most one video as a cheap ping.
 */
export async function checkStream(): Promise<StreamHealth> {
  const configured = hasStream;
  const customerCode = !!process.env.NEXT_PUBLIC_CF_STREAM_CUSTOMER_CODE;
  if (!configured) return { configured, ok: false, latencyMs: null, customerCode };
  try {
    const started = performance.now();
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream?limit=1`, {
      headers: { Authorization: `Bearer ${API_TOKEN}` },
      signal: AbortSignal.timeout(5000),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      // Surface Cloudflare's own error code/message (e.g. 9109 "Invalid API Token")
      // so the fix is obvious instead of just a bare status number.
      let detail = "";
      try {
        const body = (await res.json()) as { errors?: { code?: number; message?: string }[] };
        const first = body.errors?.[0];
        if (first) detail = ` (${first.code ?? "?"}: ${first.message ?? ""})`;
      } catch {
        /* non-JSON error body */
      }
      // Auth failures: distinguish "the token string is wrong" from "the token
      // is fine but lacks Stream permission / wrong account id" by asking
      // Cloudflare to verify the raw token.
      if (res.status === 401 || res.status === 403) {
        try {
          const v = await fetch(`${API_BASE}/user/tokens/verify`, {
            headers: { Authorization: `Bearer ${API_TOKEN}` },
            signal: AbortSignal.timeout(5000),
          });
          detail += v.ok
            ? " | token itself is VALID → the token lacks the Stream permission for THIS account, or CF_STREAM_ACCOUNT_ID is a different account's id"
            : " | token string is INVALID → the pasted value isn't the token secret (did you paste the token ID or add a space?)";
        } catch {
          /* verify unreachable — keep the base detail */
        }
      }
      return { configured, ok: false, latencyMs, customerCode, error: `Cloudflare ${res.status}${detail}` };
    }
    return { configured, ok: true, latencyMs, customerCode };
  } catch (e) {
    return {
      configured,
      ok: false,
      latencyMs: null,
      customerCode,
      error: e instanceof Error ? e.message : "stream probe failed",
    };
  }
}

interface DirectUpload {
  uid: string;
  uploadURL: string;
}

/**
 * Create a one-time direct-upload URL so the browser can upload a video straight to
 * Cloudflare Stream (no bytes through our server). Returns the `uid` to persist on
 * the post and the `uploadURL` to POST the file to.
 */
export async function createStreamDirectUpload(opts: {
  maxDurationSeconds?: number;
  creatorId?: string;
} = {}): Promise<DirectUpload | null> {
  if (!hasStream) return null;
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/direct_upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        maxDurationSeconds: opts.maxDurationSeconds ?? 3600,
        ...(opts.creatorId ? { creator: opts.creatorId } : {}),
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: DirectUpload };
    return json.result ?? null;
  } catch {
    return null;
  }
}

/**
 * Ask Cloudflare Stream to auto-generate captions for a video in `language`
 * (default English). Best-effort + fire-and-forget: generated captions are exposed
 * as a subtitle rendition in the HLS manifest, so native HLS and hls.js render them
 * automatically (accessibility) with no player changes. Safe to call after ingest;
 * Cloudflare queues it until the video finishes processing.
 */
export async function generateStreamCaptions(uid: string, language = "en"): Promise<boolean> {
  if (!hasStream) return false;
  try {
    const res = await fetch(
      `${API_BASE}/accounts/${ACCOUNT_ID}/stream/${encodeURIComponent(uid)}/captions/${encodeURIComponent(language)}/generate`,
      { method: "POST", headers: { Authorization: `Bearer ${API_TOKEN}` } },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Default multi-language subtitle set: English plus French, since the platform's
 * infra is deliberately Africa-primary (Vercel `cdg1`/Paris — see docs) and
 * Francophone Africa is a large share of that audience. Requested sequentially
 * (rare, one-time per video) at ingest and again once the Stream webhook confirms
 * the video is actually ready (a video not yet processed may silently drop the
 * request — the webhook retry makes captions reliable either way).
 */
export const DEFAULT_CAPTION_LANGUAGES = ["en", "fr"] as const;

/** Requests captions for each language; returns the ones Cloudflare accepted. */
export async function generateStreamCaptionsMulti(uid: string, languages: readonly string[]): Promise<string[]> {
  const ok: string[] = [];
  for (const lang of languages) {
    if (await generateStreamCaptions(uid, lang)) ok.push(lang);
  }
  return ok;
}

/**
 * Registers (or rotates) the account-wide Stream webhook that notifies us when a
 * video finishes processing or errors — see app/api/webhooks/stream. Call once
 * (via POST /api/admin/stream-webhook-setup); Cloudflare returns a signing secret
 * that must be set as `CF_STREAM_WEBHOOK_SECRET` for the webhook route to verify
 * incoming requests.
 */
export async function configureStreamWebhook(notificationUrl: string): Promise<{ secret: string } | null> {
  if (!hasStream) return null;
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/webhook`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ notificationUrl }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: { secret?: string } };
    return json.result?.secret ? { secret: json.result.secret } : null;
  } catch {
    return null;
  }
}

/**
 * Pull an already-stored video (e.g. an R2 public URL) into Cloudflare Stream by
 * URL. Returns the new Stream `uid`. Useful for backfilling existing posts so they
 * gain instant adaptive playback without a re-upload from the client.
 */
export async function copyToStream(sourceUrl: string, creatorId?: string): Promise<string | null> {
  return (await copyToStreamDetailed(sourceUrl, creatorId)).uid;
}

/**
 * The same copy, saying WHY when Cloudflare refuses (owner 2026-10-31: no published video had a Stream copy, and every
 * refusal was swallowed — `if (!res.ok) return null`). The reason is Cloudflare's own message (a bad token, the
 * account's storage limit, a URL it couldn't fetch); it is logged for the Vercel logs and returned to the admin
 * backfill. No secret is ever part of it.
 */
export async function copyToStreamDetailed(sourceUrl: string, creatorId?: string): Promise<{ uid: string | null; error?: string }> {
  if (!hasStream) return { uid: null, error: "Streaming isn't configured (CF_STREAM_ACCOUNT_ID / CF_STREAM_API_TOKEN)." };
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/copy`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url: sourceUrl, ...(creatorId ? { creator: creatorId } : {}) }),
    });
    const json = (await res.json().catch(() => null)) as { result?: { uid?: string }; errors?: { code?: number; message?: string }[] } | null;
    const uid = res.ok ? (json?.result?.uid ?? null) : null;
    if (uid) return { uid };
    const why = json?.errors?.map((e) => `${e.code ?? ""} ${e.message ?? ""}`.trim()).filter(Boolean).join("; ");
    const error = `Cloudflare Stream refused the copy (HTTP ${res.status})${why ? `: ${why}` : ""}.`;
    console.warn("[stream] copy refused", res.status, why ?? "");
    return { uid: null, error };
  } catch (e) {
    const error = `Couldn't reach Cloudflare Stream: ${e instanceof Error ? e.message : "network error"}.`;
    console.warn("[stream] copy failed", error);
    return { uid: null, error };
  }
}

/* ─────────────────── ad creatives: transcode by URL (0208) ─────────────────── */

/**
 * Pull an ad video into Stream by URL (a short-lived signed URL of the private
 * staging copy). Stream fetches it directly — the bytes never pass through this
 * server. `meta.adCreativeId` lets the webhook find the creative.
 */
export async function copyAdVideoToStream(sourceUrl: string, creativeId: string, maxDurationSeconds: number | null): Promise<string | null> {
  if (!hasStream) return null;
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/copy`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        url: sourceUrl,
        meta: { name: `ad-creative-${creativeId}`, adCreativeId: creativeId },
        ...(maxDurationSeconds ? { maxDurationSeconds: Math.ceil(maxDurationSeconds) } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      /*
        2026-10-10: ad videos failed with "can't be optimized right now" and
        nothing said why. Cloudflare's own codes (quota, token scope, a URL it
        cannot fetch) are logged; the token and the signed URL never are.
      */
      const body = (await res.json().catch(() => null)) as { errors?: { code?: number; message?: string }[] } | null;
      console.error("[stream] ad video copy refused", res.status, JSON.stringify(body?.errors ?? []).slice(0, 500));
      return null;
    }
    const json = (await res.json()) as { result?: { uid?: string } };
    return json.result?.uid ?? null;
  } catch (e) {
    console.error("[stream] ad video copy failed", e instanceof Error ? e.name : "error");
    return null;
  }
}

export interface StreamVideoState {
  ready: boolean;
  failed: string | null;
  durationSeconds: number | null;
  width: number | null;
  height: number | null;
}

/** Where Stream is with a video. Null when Stream cannot be asked right now. */
export async function getStreamVideo(uid: string): Promise<StreamVideoState | null> {
  if (!hasStream) return null;
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/${encodeURIComponent(uid)}`, {
      headers: { Authorization: `Bearer ${API_TOKEN}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return { ready: false, failed: "not_found", durationSeconds: null, width: null, height: null };
    if (!res.ok) return null;
    const r = ((await res.json()) as { result?: { readyToStream?: boolean; duration?: number; input?: { width?: number; height?: number }; status?: { state?: string; errorReasonCode?: string } } }).result;
    if (!r) return null;
    const failed = r.status?.state === "error" ? r.status.errorReasonCode || "error" : null;
    return {
      ready: !!r.readyToStream,
      failed,
      durationSeconds: typeof r.duration === "number" && r.duration > 0 ? r.duration : null,
      width: r.input?.width && r.input.width > 0 ? r.input.width : null,
      height: r.input?.height && r.input.height > 0 ? r.input.height : null,
    };
  } catch {
    return null;
  }
}

/**
 * Ask for (or read) the single-file MP4 rendition — what a plain `<video src>`
 * plays. Idempotent: asking again returns the same download. `url` is set once
 * `status` is "ready".
 */
export async function ensureStreamMp4(uid: string): Promise<{ status: "ready" | "inprogress" | "error"; url: string | null } | null> {
  if (!hasStream) return null;
  try {
    const res = await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/${encodeURIComponent(uid)}/downloads`, {
      method: "POST",
      headers: { Authorization: `Bearer ${API_TOKEN}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const d = ((await res.json()) as { result?: { default?: { status?: string; url?: string } } }).result?.default;
    if (!d) return null;
    const status = d.status === "ready" ? "ready" : d.status === "error" ? "error" : "inprogress";
    return { status, url: status === "ready" && d.url ? d.url : null };
  } catch {
    return null;
  }
}

/** Remove a Stream video (a superseded or failed ad creative). Best-effort. */
export async function deleteStreamVideo(uid: string): Promise<void> {
  if (!hasStream) return;
  try {
    await fetch(`${API_BASE}/accounts/${ACCOUNT_ID}/stream/${encodeURIComponent(uid)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${API_TOKEN}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    /* an orphan in Stream costs storage, never correctness */
  }
}
