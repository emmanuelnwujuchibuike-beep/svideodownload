import { deviceSignals } from "@/lib/security/device-signals";
import { getClient } from "@/lib/supabase/client-lazy";

/**
 * The browser's door to the download worker — previews and files with no
 * Vercel hop (owner, 2026-10-08: "fix the vercel issue, so vercel doesn't
 * consume … the speed is what needs attention").
 *
 * Measured on production that day, before this: every download made a Vercel
 * ticket call (0.8–1.9 s) and every preview went through a Vercel proxy, before
 * the worker did any real work. Now both go straight to the worker, which runs
 * every check itself (app/api/download/route.ts → browserDirectDownload).
 *
 * Requests are CORS "simple" (`text/plain`, no custom header), so there is no
 * preflight round trip. The member's access token rides in the body.
 *
 * `NEXT_PUBLIC_DOWNLOAD_ORIGIN` points this at another host — a Cloudflare-
 * fronted name such as dl.frenzsave.com once its DNS exists — without a code
 * change. `NEXT_PUBLIC_DOWNLOAD_DIRECT=0` is the kill switch back to the
 * same-origin routes.
 */
export const DOWNLOAD_ORIGIN = (process.env.NEXT_PUBLIC_DOWNLOAD_ORIGIN || "https://svideodownload-worker-production.up.railway.app").trim().replace(/\/$/, "");

export function workerDirectEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DOWNLOAD_DIRECT !== "0";
}

const SIMPLE = { "Content-Type": "text/plain;charset=UTF-8" } as const;

/** The signed-in member's access token, read locally (no request); null when signed out. */
export async function accessToken(): Promise<string | null> {
  try {
    const supabase = await getClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * A worker that predates the direct path refuses a secret-less call with 403
 * `{"code":"INTERNAL"}`. During a deploy the site can go live minutes before
 * the worker does (measured 2026-10-08), so that one answer means "use the old
 * door this time" — and the moment the new worker is up, the direct path takes
 * over by itself. Any other answer is the worker's own and is returned as-is.
 */
export function isOldWorkerRefusal(res: Response): boolean {
  return res.status === 403 && !(res.headers.get("access-control-allow-origin") ?? "");
}

function sameOriginMetadata(body: string, signal?: AbortSignal): Promise<Response> {
  return fetch("/api/metadata", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal });
}

/**
 * The fetch body: the link, and who is asking — the device id, its fingerprint and (signed in) the
 * access token — for the ban check (0267, app/api/metadata). In the BODY: the direct worker call
 * carries no cookies, and a custom header would cost a CORS preflight. Never blocks the fetch: a
 * signal that cannot be read is simply left out.
 */
async function metadataBody(url: string): Promise<string> {
  const [sig, token] = await Promise.all([deviceSignals().catch(() => null), accessToken()]);
  return JSON.stringify({ url, ...(sig?.deviceId ? { d: sig.deviceId } : {}), ...(sig?.fingerprint ? { f: sig.fingerprint } : {}), ...(token ? { t: token } : {}) });
}

/** POST /api/metadata — the preview. Same JSON answer as the old same-origin route. */
export async function postMetadata(url: string, signal?: AbortSignal): Promise<Response> {
  const body = await metadataBody(url);
  if (!workerDirectEnabled()) return sameOriginMetadata(body, signal);
  try {
    const res = await fetch(`${DOWNLOAD_ORIGIN}/api/metadata`, { method: "POST", headers: SIMPLE, body, signal, mode: "cors", credentials: "omit" });
    return isOldWorkerRefusal(res) ? sameOriginMetadata(body, signal) : res;
  } catch (e) {
    if (signal?.aborted) throw e;
    // An old worker's 403 carries no CORS header, so the browser reports it as a
    // network error, not a 403 — the same compatibility door applies.
    return sameOriginMetadata(body, signal);
  }
}

/**
 * A same-origin `/api/download?…` target → the worker's direct request body.
 * The query is the download manager's own vocabulary (url, formatId, kind,
 * title, t, b, hevc, rewardToken, itemIndex); nothing else is forwarded.
 */
export function directDownloadBody(target: string, token: string | null): Record<string, unknown> {
  const sp = new URL(target, "https://x.invalid").searchParams;
  const body: Record<string, unknown> = {};
  for (const k of ["url", "formatId", "kind", "title", "t", "b", "d", "f", "rewardToken", "itemIndex"]) {
    const v = sp.get(k);
    if (v !== null) body[k] = v;
  }
  if (sp.get("hevc") === "1") body.hevc = true;
  if (token) body.accessToken = token;
  return body;
}

/**
 * An ANONYMOUS reward download goes through the ticket door, not direct.
 * The reward session was recorded with the IP the SITE saw — through
 * Cloudflare, often an IPv6 address or an edge address — while the worker sees
 * the visitor's own IPv4 (measured 2026-10-08: 104.23.x vs 105.118.x), so the
 * ownership check could never match there. The site still verifies it with its
 * own view and the bytes still come from the worker. A signed-in member is
 * matched by account, not IP, and goes direct.
 */
export function needsSiteForReward(target: string, token: string | null): boolean {
  return !token && new URL(target, "https://x.invalid").searchParams.has("rewardToken");
}

/** POST /api/download on the worker: the checks and the file in ONE response. */
export async function postDirectDownload(target: string, signal: AbortSignal, token?: string | null): Promise<Response> {
  const body = directDownloadBody(target, token === undefined ? await accessToken() : token);
  return fetch(`${DOWNLOAD_ORIGIN}/api/download`, { method: "POST", headers: SIMPLE, body: JSON.stringify(body), signal, mode: "cors", credentials: "omit" });
}

/**
 * The browser could not reach the download server at all: tell the site, which checks the server itself and emails
 * the admin when it is down (app/api/ops/worker-down, owner 2026-12-13). A device that is offline says nothing: that is
 * its own network, not the server. Fire-and-forget; never throws, never delays the failure the member sees.
 */
export function reportServerUnreachable(what: "download" | "preview"): void {
  try {
    if (typeof navigator === "undefined" || navigator.onLine === false) return;
    const body = JSON.stringify({ what });
    // a beacon outlives the page and never competes with the download for the connection
    if (typeof navigator.sendBeacon === "function") navigator.sendBeacon("/api/ops/worker-down", new Blob([body], { type: "application/json" }));
  } catch {
    /* a report must never break the download card */
  }
}
