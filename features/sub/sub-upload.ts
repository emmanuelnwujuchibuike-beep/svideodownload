"use client";

import { putSigned, UploadError } from "@/lib/storage/client-upload";

/*
  AN EXCLUSIVE ORIGINAL GOES UP FAST, AND STARTS THE MOMENT IT IS PICKED (owner, 2026-11-01: "exclusive post of above
  3 minutes still takes too long, exclusive post should upload fast without any round trip so it can carry large file
  like 20 minutes").

  · It starts at PICK time (beginOriginalUpload), so the caption, the audience and the blur choice are written while it
    goes up; Post then waits only for what is left — or nothing. Post reuses the same upload (originalUpload), and starts
    it again only if it failed.
  · A small file is one request, as before. A big video goes in PIECES (MULTIPART_FROM and up): SUB_PART_BYTES each,
    LANES at a time, straight to private storage, every piece retried on its own — a dropped connection costs one piece,
    never the whole file. The server only signs the pieces and finishes the file (app/api/sub/posts/upload/multipart).
  · The file is sent exactly as picked: same quality.
*/

/** From this size a video goes in pieces. */
export const MULTIPART_FROM = 48 * 1024 * 1024;
/**
 * Pieces in flight at once ACROSS EVERY FILE being sent — several connections fill a phone's uplink better than one, but
 * two big videos share these four instead of opening eight (owner, 2026-11-01: "now is just stuck").
 */
export const LANES = 4;
/** A piece's own retries: these pauses, and while offline it waits for the connection first. */
const PART_RETRY_PAUSES_MS = [1000, 3000, 8000, 15000, 30000] as const;
/**
 * A piece that has reported no progress for this long is cut off and sent again. A connection that hangs (the phone
 * changed network, or the app was in the background) never fires an error, so without this the bar waited forever —
 * production 2026-11-01: two uploads stopped part-way and never finished.
 */
export const PART_STALL_MS = 45_000;

type Kind = "image" | "video";
interface Handle {
  promise: Promise<string>;
  progress: number;
  failed: boolean;
  listeners: Set<(p: number) => void>;
}

const started = new WeakMap<File, Handle>();
const extOf = (f: File) => (f.name.split(".").pop() || (f.type.split("/")[1] ?? "")).toLowerCase().slice(0, 8);

/** Start sending this original now (at pick). Safe to call more than once: one upload per file. */
export function beginOriginalUpload(file: File, kind: Kind): void {
  const h = started.get(file);
  if (!h || h.failed) start(file, kind);
}

/** The key of this file's original in private storage — the early upload if it is running or done, else a new one. */
export function originalUpload(file: File, kind: Kind, onProgress?: (p: number) => void): Promise<string> {
  let h = started.get(file);
  if (!h || h.failed) h = start(file, kind);
  if (onProgress) {
    h.listeners.add(onProgress);
    onProgress(h.progress);
  }
  return h.promise;
}

function start(file: File, kind: Kind): Handle {
  const h: Handle = { promise: Promise.resolve(""), progress: 0, failed: false, listeners: new Set() };
  const report = (p: number) => {
    h.progress = p;
    for (const l of h.listeners) l(p);
  };
  h.promise = (kind === "video" && file.size >= MULTIPART_FROM ? inPieces(file, report) : inOne(file, kind, report)).then(
    (key) => {
      report(1);
      return key;
    },
    (e: unknown) => {
      h.failed = true;
      throw e;
    },
  );
  // an early upload nobody is waiting on yet must not surface as an unhandled rejection
  h.promise.catch(() => {});
  started.set(file, h);
  return h;
}

async function plan(kind: Kind, file: File): Promise<{ key: string; uploadUrl: string }> {
  const j = await fetch("/api/sub/posts/upload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ext: extOf(file) }) })
    .then((r) => r.json())
    .catch(() => {
      throw new Error("Couldn't reach Frenzsave. Check your connection and try again.");
    });
  if (!j?.ok) throw new Error(j?.error ?? "Couldn't upload.");
  return { key: j.key as string, uploadUrl: j.uploadUrl as string };
}

/** One request, and one retry on a fresh link (the composer's rule before 2026-11-01). */
async function inOne(file: File, kind: Kind, onProgress: (p: number) => void): Promise<string> {
  const headers = { "Content-Type": file.type || "application/octet-stream", "Cache-Control": "private, no-store" };
  let p = await plan(kind, file);
  try {
    await putSigned(p.uploadUrl, file, headers, { onProgress });
  } catch (e) {
    const again = e instanceof UploadError && e.causeName !== "AbortError" && (e.status === 0 || e.status === 403 || e.status >= 500);
    if (!again) throw e;
    p = await plan(kind, file);
    await putSigned(p.uploadUrl, file, headers, { onProgress });
  }
  return p.key;
}

type MultipartAnswer = { ok?: boolean; error?: string; key?: string; uploadId?: string; partBytes?: number; parts?: string[] };
const multipart = (body: Record<string, unknown>): Promise<MultipartAnswer> =>
  fetch("/api/sub/posts/upload/multipart", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json() as Promise<MultipartAnswer>)
    .catch((): MultipartAnswer => ({ ok: false, error: "Couldn't reach Frenzsave. Check your connection and try again." }));

// the shared lanes: a piece waits for a free one, first come first served
let free = LANES;
const queue: (() => void)[] = [];
function lane(): Promise<() => void> {
  const take = () => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = queue.shift();
      if (next) next();
      else free++;
    };
  };
  if (free > 0) {
    free--;
    return Promise.resolve(take());
  }
  return new Promise((resolve) => queue.push(() => resolve(take())));
}

/** One piece, abandoned when it stops moving for PART_STALL_MS (the retry loop then sends it again). */
async function sendPiece(url: string, piece: Blob, onFraction: (f: number) => void): Promise<void> {
  const ctl = new AbortController();
  let stalled = false;
  let timer = 0;
  const arm = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      stalled = true;
      ctl.abort();
    }, PART_STALL_MS);
  };
  arm();
  try {
    await putSigned(url, piece, {}, {
      signal: ctl.signal,
      onProgress: (f) => {
        arm();
        onFraction(f);
      },
    });
  } catch (e) {
    if (stalled) throw new UploadError("The upload stopped moving. Check your connection and try again.", "put", 0, "Stalled");
    throw e;
  } finally {
    window.clearTimeout(timer);
  }
}

async function inPieces(file: File, onProgress: (p: number) => void): Promise<string> {
  const s = await multipart({ action: "start", ext: extOf(file), size: file.size, contentType: file.type || "video/mp4" });
  if (!s.ok || !s.key || !s.uploadId || !s.partBytes || !s.parts?.length) throw new Error(s.error ?? "Couldn't start the upload.");
  const { key, uploadId, partBytes, parts } = s as { key: string; uploadId: string; partBytes: number; parts: string[] };
  const sent = new Array<number>(parts.length).fill(0);
  const show = () => onProgress(Math.min(0.99, sent.reduce((a, b) => a + b, 0) / file.size));
  let next = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (!failed && next < parts.length) {
      const i = next++;
      const piece = file.slice(i * partBytes, Math.min(file.size, (i + 1) * partBytes));
      for (let attempt = 0; ; attempt++) {
        const release = await lane();
        try {
          await sendPiece(parts[i]!, piece, (f) => {
            sent[i] = f * piece.size;
            show();
          });
          sent[i] = piece.size;
          show();
          break;
        } catch (e) {
          sent[i] = 0;
          show();
          if (failed || attempt >= PART_RETRY_PAUSES_MS.length) {
            failed ??= e;
            throw e;
          }
        } finally {
          release();
        }
        // the pause is taken OFF the lane, so another piece (or another file) uses the connection meanwhile
        await pause(PART_RETRY_PAUSES_MS[attempt]!);
      }
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(LANES, parts.length) }, worker));
  } catch (e) {
    void multipart({ action: "abort", key, uploadId });
    throw e;
  }
  const done = await multipart({ action: "complete", key, uploadId, parts: parts.length });
  if (!done.ok) {
    void multipart({ action: "abort", key, uploadId });
    throw new Error(done.error ?? "Couldn't finish the upload.");
  }
  return key;
}

/** A pause before a retry — and while the phone says it is offline, until it is back (at most 30 s). */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const back = () => {
        window.clearTimeout(cap);
        window.removeEventListener("online", back);
        window.setTimeout(resolve, 500);
      };
      const cap = window.setTimeout(back, 30_000);
      window.addEventListener("online", back);
      return;
    }
    window.setTimeout(resolve, ms);
  });
}
