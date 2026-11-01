"use client";

import { beginCriticalActivity } from "@/lib/pwa/activity-lock";
import { createClient } from "@/lib/supabase/client";

import { MEDIA_CACHE_CONTROL, MEDIA_MAX_AGE_SECONDS } from "./cache-control";
import { POST_BUCKET } from "./buckets";

export type UploadPlan =
  | { backend: "r2"; key: string; uploadUrl: string; publicUrl: string }
  | { backend: "supabase"; key: string };

/*
  ═══════════════════════════════════════════════════════════════════════════
   🔴 VIDEOS MUST UPLOAD (owner, 2026-11-01: "I can't post videos anywhere, story, feed, reels exclusive, only image
      can post" — the feed composer said Safari's bare "Load failed")
  ═══════════════════════════════════════════════════════════════════════════

  "Load failed" is Safari's message for a request that never got a readable answer. On an iPhone the usual cause for a
  VIDEO (and not a photo) is the picked file itself: Photos hands the page a TEMPORARY copy of a video, and iOS may
  delete it while the composer is open — the preview keeps playing from what it already decoded, but the bytes can no
  longer be read when the upload starts. Photos are not affected the same way.

  So, everywhere a file is uploaded from the browser:
    · `holdPickedFile` copies a picked video into the page's own memory the moment it is picked, before the file input
      is reset — iOS clearing its temporary copy can no longer break the upload;
    · every PUT to storage goes through ONE XMLHttpRequest path (the progress path already used it), so a refusal comes
      back with a real status instead of a network-level "Load failed";
    · a network failure is retried once, on a fresh upload link;
    · the message says what to do, and `reportUploadFailure` records the stage, status and file shape (never the file,
      never who) in the server log, so the next failure is diagnosable without guessing.
*/

/** Why an upload stopped — the composer shows `message`; `stage`/`status` go to the failure report. */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly stage: "read" | "presign" | "put",
    readonly status = 0,
    readonly causeName = "",
  ) {
    super(message);
    this.name = "UploadError";
  }
}

const MSG_UNREADABLE = "Your phone released that video before it could be sent. Remove it, pick it again, and post right away.";
const MSG_NETWORK = "The upload was interrupted. Check your connection and try again.";

/** Files up to this size are copied into memory at pick time (a 100 MB video is ~100 MB of RAM for a moment). */
const HOLD_MAX_BYTES = 150 * 1024 * 1024;

/**
 * A picked file the page owns: the same bytes, copied into memory so iOS cannot take them back. Call it as soon as a
 * file is picked, BEFORE the file input is reset. Throws an UploadError (stage "read") when the file can no longer be
 * read — the picker's copy is already gone, so the member must pick it again.
 */
export async function holdPickedFile(file: File): Promise<File> {
  if (file.size > HOLD_MAX_BYTES) return file;
  try {
    const bytes = await file.arrayBuffer();
    return new File([bytes], file.name, { type: file.type, lastModified: file.lastModified });
  } catch (e) {
    throw new UploadError(MSG_UNREADABLE, "read", 0, e instanceof Error ? e.name : "");
  }
}

/**
 * Ask the server for an upload plan (/api/uploads/presign) — a presigned R2
 * PUT URL when Cloudflare R2 is configured, else a Supabase object key. Pure
 * signature generation server-side (no bytes move, no row is created), so
 * this is safe and cheap to call ahead of an actual upload — see
 * `uploadWithPlan`, and `download-player.tsx`'s publish flow, which requests
 * a plan the moment the ••• sheet opens (real user intent to maybe publish)
 * instead of only after "Publish" is tapped, shaving that round-trip off the
 * critical path. R2 presigned URLs are short-lived (5 min), so a caller that
 * prefetches should fall back to a fresh `presignUpload` if the PUT fails.
 */
export async function presignUpload(kind: "video" | "audio" | "image" | "document", ext: string): Promise<UploadPlan> {
  let res: Response;
  try {
    res = await fetch("/api/uploads/presign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, ext }),
    });
  } catch (e) {
    throw new UploadError("Couldn't reach Frenzsave. Check your connection and try again.", "presign", 0, e instanceof Error ? e.name : "");
  }
  const json = (await res.json().catch(() => null)) as { ok: true; data: UploadPlan } | { ok: false; error: { message: string } } | null;
  if (!res.ok || !json || !json.ok) {
    throw new UploadError(json && !json.ok ? json.error.message : "Couldn't start the upload.", "presign", res.status);
  }
  return json.data;
}

/**
 * PUT bytes to a presigned storage URL over XMLHttpRequest. Resolves on 2xx; otherwise an UploadError carrying the
 * HTTP status (0 = the request never got an answer the page could read).
 */
export function putSigned(
  url: string,
  data: Blob | File,
  headers: Record<string, string>,
  opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new UploadError("Upload cancelled.", "put"));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && opts.onProgress) opts.onProgress(Math.max(0, Math.min(1, e.loaded / e.total)));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        opts.onProgress?.(1);
        resolve();
      } else {
        reject(new UploadError(`Storage refused the upload (${xhr.status}). Try again.`, "put", xhr.status));
      }
    };
    xhr.onerror = () => reject(new UploadError(MSG_NETWORK, "put", 0, "NetworkError"));
    xhr.ontimeout = () => reject(new UploadError(MSG_NETWORK, "put", 0, "Timeout"));
    xhr.onabort = () => reject(new UploadError("Upload cancelled.", "put", 0, "AbortError"));
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(data);
  });
}

/** A failure the member can fix by trying again — worth one automatic retry on a fresh link. */
function retryable(e: unknown): boolean {
  return e instanceof UploadError && e.stage === "put" && e.causeName !== "AbortError" && (e.status === 0 || e.status === 403 || e.status >= 500);
}

/** Can the page still read this file? (false = the picker's temporary copy is gone) */
async function readable(data: Blob | File): Promise<boolean> {
  try {
    await data.slice(0, 1).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

/** Execute an already-obtained upload plan against real bytes. */
export async function uploadWithPlan(plan: UploadPlan, data: Blob | File, contentType: string): Promise<string> {
  return uploadWithPlanProgress(plan, data, contentType);
}

/**
 * Upload post/reel/story media from the browser and get back its public URL.
 * Convenience wrapper over `presignUpload` + `uploadWithPlan` for callers
 * that don't need to prefetch the plan ahead of time. A network failure is
 * retried once on a FRESH plan (a new key and link).
 */
export async function uploadPostMedia(opts: {
  data: Blob | File;
  kind: "video" | "audio" | "image" | "document";
  ext: string;
  contentType: string;
}): Promise<string> {
  let plan = await presignUpload(opts.kind, opts.ext);
  for (let attempt = 0; ; attempt++) {
    try {
      return await uploadWithPlan(plan, opts.data, opts.contentType);
    } catch (e) {
      if (!retryable(e) || attempt >= RETRY_PAUSES_MS.length) throw e;
      if (!(await readable(opts.data))) throw new UploadError(MSG_UNREADABLE, "read", 0, "NotReadableError");
      await settle(RETRY_PAUSES_MS[attempt]!);
      plan = await presignUpload(opts.kind, opts.ext);
    }
  }
}

/*
  🔴 A SHORT DROP DOES NOT FAIL THE POST (owner, 2026-11-01: a reel failed with "The upload was interrupted" — the
  production log shows the same 2.2 MB file refused five times in 26 seconds, then posted fine two minutes later). It was
  one immediate retry; a phone on LTE can lose the connection for longer than that. Now: a pause, a fresh link, again —
  up to RETRY_PAUSES_MS.length more tries — and while the phone reports itself offline, it waits for it to come back.
*/
const RETRY_PAUSES_MS = [1500, 4000] as const;
/** The most a retry waits for the connection to return before trying anyway. */
const OFFLINE_WAIT_MS = 15_000;

function settle(pauseMs: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false && typeof window !== "undefined") {
      const done = () => {
        window.clearTimeout(cap);
        window.removeEventListener("online", done);
        // a beat after the radio is back, before the next try
        window.setTimeout(resolve, 500);
      };
      const cap = window.setTimeout(done, OFFLINE_WAIT_MS);
      window.addEventListener("online", done);
      return;
    }
    setTimeout(resolve, pauseMs);
  });
}

/**
 * `uploadWithPlan`, with PROGRESS and CANCELLATION.
 *
 * ── Owner, 2026-09-13: "posting a video takes too long" ────────────────────
 *
 * Half of "too long" is a spinner: a 60 MB upload on mobile data is a minute
 * of nothing moving. `fetch()` cannot report upload progress, so the R2 PUT
 * goes through XMLHttpRequest here — same URL, same headers, same bytes —
 * and `onProgress` gets a 0..1 fraction as they leave the phone. The other
 * half is WHEN it starts; see features/create/upload-ahead.ts.
 *
 * `signal` aborts the transfer (a removed item, an unmounted composer). The
 * Supabase fallback has no progress API and takes the plain path.
 */
export async function uploadWithPlanProgress(
  plan: UploadPlan,
  data: Blob | File,
  contentType: string,
  opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  // Held for the actual byte transfer only — a service-worker-driven reload
  // mid-PUT would silently drop the upload with no way to resume it.
  const endCriticalActivity = beginCriticalActivity();
  try {
    if (plan.backend === "r2") {
      // Cache-Control is stored as object metadata and then served on every GET (see MEDIA_CACHE_CONTROL): without it
      // R2 returned no Cache-Control and browsers re-fetched the file on every mount. Sent unsigned, like Content-Type:
      // the presigned URL uses query signing, so headers outside SignedHeaders don't break the signature but ARE stored.
      try {
        await putSigned(plan.uploadUrl, data, { "Content-Type": contentType, "Cache-Control": MEDIA_CACHE_CONTROL }, opts);
      } catch (e) {
        if (e instanceof UploadError && e.status === 0 && e.causeName !== "AbortError" && !(await readable(data))) {
          throw new UploadError(MSG_UNREADABLE, "read", 0, "NotReadableError");
        }
        throw e;
      }
      return plan.publicUrl;
    }

    // Supabase fallback — upload to the server-chosen, owner-scoped key.
    const supabase = createClient();
    const { error } = await supabase.storage
      .from(POST_BUCKET)
      // 1h was far too short for content that can never change: every upload key
      // is unique, so the bytes at a URL are immutable and can be cached for a
      // year. This is Supabase's egress being paid over and over for no reason
      // (the 5GB cap has already been hit once).
      .upload(plan.key, data, { upsert: true, contentType, cacheControl: String(MEDIA_MAX_AGE_SECONDS) });
    if (error) throw new UploadError("Upload failed. Try a smaller file.", "put", 0, "SupabaseStorage");
    const { data: pub } = supabase.storage.from(POST_BUCKET).getPublicUrl(plan.key);
    return pub.publicUrl;
  } finally {
    endCriticalActivity();
  }
}

/**
 * One line in the server log when an upload fails for good (POST /api/report/upload-failure): the surface, the stage,
 * the status and the file's TYPE and SIZE — never the file, never an account. Best effort, never awaited.
 */
export function reportUploadFailure(surface: string, error: unknown, file?: Blob | File | null): void {
  try {
    const e = error instanceof UploadError ? error : null;
    const body = JSON.stringify({
      surface,
      stage: e?.stage ?? "unknown",
      status: e?.status ?? 0,
      cause: e?.causeName || (error instanceof Error ? error.name : ""),
      message: (error instanceof Error ? error.message : String(error)).slice(0, 200),
      type: file?.type ?? "",
      size: file?.size ?? 0,
      ext: file && "name" in file ? ((file as File).name.split(".").pop() ?? "").slice(0, 8) : "",
      online: typeof navigator !== "undefined" ? navigator.onLine : null,
    });
    const blob = new Blob([body], { type: "application/json" });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/report/upload-failure", blob)) return;
    void fetch("/api/report/upload-failure", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch {
    /* a report must never throw into the composer */
  }
}
