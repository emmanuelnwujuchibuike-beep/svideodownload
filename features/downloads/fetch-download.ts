import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { downloadUrl } from "@/lib/client-download";
import { deviceSignals } from "@/lib/security/device-signals";
import type { MediaKind } from "@/types";

import { accessToken, isOldWorkerRefusal, needsSiteForReward, postDirectDownload, reportServerUnreachable, workerDirectEnabled } from "./worker-direct";

/**
 * A history item's file, fetched to PLAY it, preload it or warm the cache — the SAME door as a download.
 *
 * 🔴 2026-11-27 (owner: "old downloads in history failed to reload" — and before that, a free visitor at the daily
 * limit whose download failed could still get it by opening it from History). These callers used a plain
 * `fetch("/api/download?…")`: a GET on VERCEL, which proxies every byte from the worker (the cost the 10-08 direct
 * path removed) and keys a guest's daily cap on the IP Vercel sees — a different counter from the worker's, so the
 * limit reached on one was fresh on the other. Through `fetchDownload` it is the worker, one counter, no Vercel.
 *
 * `t` is the record's id: the warm-up, the preload and the play of ONE item share one receipt, so they cost one
 * unit between them, not one each.
 */
export async function fetchRecordMedia(
  rec: { id?: string; url: string; formatId: string; kind: MediaKind; title?: string; directUrl?: string | null },
  signal: AbortSignal = new AbortController().signal,
): Promise<Response> {
  // a member's kept copy first: it outlives the original link (a Snapchat story is gone after a day)
  const kept = await fetchVaultCopy(rec, signal);
  if (kept) return kept;
  if (rec.directUrl) return fetch(rec.directUrl, { signal });
  return fetchDownload(downloadUrl({ url: rec.url, formatId: rec.formatId, kind: rec.kind, title: rec.title, t: rec.id }), signal);
}

/**
 * A signed-in member's kept copy of a download (lib/vault/vault.ts), or null.
 *
 * 🔴 Owner, 2026-12-14: "member should never have to download again, even snapchat". The worker copies every member
 * download into their private vault as it streams; this reads it back — a short-lived private link from /api/vault,
 * then the file straight from storage (no worker, no daily-limit unit). Null when they are a guest, nothing was kept,
 * or anything fails: the caller then uses the original link as before. An abort still aborts.
 */
export async function fetchVaultCopy(
  rec: { url: string; formatId: string; kind: MediaKind },
  signal: AbortSignal = new AbortController().signal,
): Promise<Response | null> {
  // a browser only (hasAuthCookie answers yes outside one), and a member only: a guest has no vault
  if (typeof document === "undefined" || !hasAuthCookie() || !/^https?:\/\//.test(rec.url)) return null;
  try {
    const q = new URLSearchParams({ url: rec.url, formatId: rec.formatId, kind: rec.kind });
    const link = await fetch(`/api/vault?${q.toString()}`, { signal, cache: "no-store" });
    if (!link.ok) return null;
    const j = (await link.json()) as { url?: string };
    if (!j.url) return null;
    const res = await fetch(j.url, { signal });
    return res.ok && res.body ? res : null;
  } catch (e) {
    if (signal.aborted) throw e;
    return null;
  }
}

/**
 * The download's bytes — from the worker DIRECTLY when the server allows it.
 *
 * FOT brief (owner, 2026-10-06). `/api/download` used to pipe every byte from
 * the Railway worker through Vercel. With `direct=1` the server still does
 * every check (rate limit, daily quota, reward redemption, analytics), then
 * answers a small JSON ticket instead of the file (`x-frenz-direct: 1`); the
 * worker verifies the ticket's signature and streams to the browser itself.
 *
 * A server without the switch on ignores `direct=1` and streams as before, so
 * this is safe to ship first.
 *
 * 🔴 NO VERCEL FALLBACK FOR THE BYTES (owner, 2026-10-08: "don't add Vercel to
 * the Download path or include Vercel fast origin to it"). This used to retry
 * WITHOUT `direct=1` whenever the worker could not be reached — which streams
 * every byte back through Vercel, the exact cost the direct path exists to
 * remove, and on the same flaky network it rarely helped. Now a failed direct
 * attempt asks for a FRESH ticket once and goes to the worker again (a deploy
 * restart or a dropped connection is usually gone by then); if that fails too,
 * the download fails honestly with our own JSON error. The second ticket costs
 * no second quota unit (`t` is the receipt) and no second ad (a reward item may
 * be re-redeemed by design, reward-sessions.ts Part 19).
 */
const DIRECT_ATTEMPTS = 2;

function unreachable(): Response {
  // the server (Railway) did not answer: the site checks it and emails the admin (owner 2026-12-13)
  reportServerUnreachable("download");
  return new Response(JSON.stringify({ error: "We couldn't reach the download server. Please try again.", code: "DOWNLOAD_FAILED" }), {
    status: 503,
    headers: { "content-type": "application/json" },
  });
}

/** Our own answer (the file, or one of our JSON refusals) — anything else is a broken door. */
function isOurAnswer(res: Response): boolean {
  return res.ok || (res.headers.get("content-type") ?? "").includes("application/json");
}

/**
 * A guest's download carries this device's id (`d`): with the network address it is the key of the server's
 * one-download-a-day lock (lib/downloads/guest-pass.ts, owner 2026-11-29). A member's never does — they are known by
 * their account.
 */
export async function withDevice(target: string): Promise<string> {
  /*
    Owner 2026-12-01: a MEMBER's download carries them too — new-account limits belong to the FIRST account made on a phone
    (lib/downloads/audience-limits-server.ts firstAccountOnDevice), so a second account on the same phone is known.
  */
  if (/[?&]d=/.test(target)) return target;
  // the id AND the fingerprint: the lock is on the device, never on a shared network (lib/downloads/guest-pass.ts guestKeys)
  const sig = await deviceSignals().catch(() => null);
  let out = target;
  if (sig?.deviceId) out += `&d=${encodeURIComponent(sig.deviceId)}`;
  if (sig?.fingerprint) out += `&f=${encodeURIComponent(sig.fingerprint)}`;
  return out;
}

export async function fetchDownload(target: string, signal: AbortSignal): Promise<Response> {
  if (!target.startsWith("/api/download?")) return fetch(target, { signal });
  target = await withDevice(target);

  /*
    2026-10-08 (owner: "fix the vercel issue … the speed is what needs
    attention"): straight to the worker, which runs the checks AND streams the
    file in one response — no ticket call first (see ./worker-direct.ts).
    Same retry rule as below: one more attempt, never Vercel.
  */
  const token = workerDirectEnabled() ? await accessToken() : null;
  if (workerDirectEnabled() && !needsSiteForReward(target, token)) {
    let oldWorker = false;
    for (let attempt = 0; attempt < DIRECT_ATTEMPTS && !oldWorker; attempt++) {
      try {
        const res = await postDirectDownload(target, signal, token);
        if (isOldWorkerRefusal(res)) oldWorker = true;
        else if (isOurAnswer(res)) return res;
      } catch (e) {
        if (signal.aborted) throw e;
        // an old worker's 403 has no CORS header, so it surfaces as a network error
        oldWorker = true;
      }
    }
    // Only a worker that predates the direct path (mid-deploy) gets here: the
    // ticket door below still keeps the bytes off Vercel.
    if (!oldWorker) return unreachable();
  }

  for (let attempt = 0; attempt < DIRECT_ATTEMPTS; attempt++) {
    const res = await fetch(`${target}&direct=1`, { signal });
    if (!res.ok || res.headers.get("x-frenz-direct") !== "1") return res;
    let ticketUrl: string | null = null;
    try {
      const body = (await res.json()) as { url?: unknown };
      ticketUrl = typeof body.url === "string" && /^https:\/\//.test(body.url) ? body.url : null;
    } catch {
      /* unreadable ticket — ask for another */
    }
    if (!ticketUrl) continue;
    try {
      const direct = await fetch(ticketUrl, { signal, mode: "cors", credentials: "omit" });
      /*
        Use the worker's answer when it is the file, or one of OUR refusals (JSON:
        too large, rate limited, expired). Anything else — a 404 from a worker
        mid-deploy, a gateway's HTML error page — is worth one more ticket.
      */
      if (isOurAnswer(direct)) return direct;
    } catch (e) {
      if (signal.aborted) throw e;
      /* not reachable this time — one more ticket, then an honest failure */
    }
  }
  return unreachable();
}
