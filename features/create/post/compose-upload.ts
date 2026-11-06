"use client";

import { captureVideoPoster } from "@/lib/media/video-poster";
import { readImageSize } from "@/lib/media/read-image-size";
import { IMAGE_TYPES, mediaProblem, VIDEO_TYPES, type MediaKind } from "@/lib/compose/rules";
import { holdPickedFile, putSigned, reportUploadFailure, uploadPostMedia, UploadError } from "@/lib/storage/client-upload";

import { composeApi, ComposeApiError, type DraftMedia, type UploadPlan } from "./compose-api";

/**
 * Create Post's upload engine (owner brief 2026-11-06 §2.3). Every picked file starts uploading at once, before Post is
 * tapped, at most two at a time. A big video goes up in resumable pieces (R2 multipart, lib/storage/r2.ts): pausing,
 * or losing the connection, keeps every piece already in storage, and resuming asks storage which pieces it has and sends
 * only the rest. A small file is one PUT, retried on a fresh link. Progress and "about N s left" come from the real
 * transfer rate. The server is told only when storage has the bytes (media/complete checks storage itself).
 *
 * Framework-free: React reads it through `subscribe` / `snapshot` (useSyncExternalStore).
 */

export type JobStatus = "preparing" | "queued" | "uploading" | "paused" | "done" | "failed";

export interface UploadJob {
  localId: string;
  file: File;
  kind: MediaKind;
  /** a local picture for the tray and the stage, ready before a byte is sent */
  preview: string;
  posterBlob: Blob | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  status: JobStatus;
  /** 0–1 */
  progress: number;
  error: string | null;
  mediaId: string | null;
  media: DraftMedia | null;
}

const MAX_PARALLEL = 2;
const PART_PARALLEL = 3;

type Listener = () => void;

async function videoDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const done = (ms: number | null) => {
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

const kindOf = (f: File): MediaKind | null => (VIDEO_TYPES[f.type.toLowerCase()] ? "video" : IMAGE_TYPES[f.type.toLowerCase()] ? (f.type === "image/gif" ? "gif" : "image") : null);

export class ComposeUploader {
  private jobs: UploadJob[] = [];
  private listeners = new Set<Listener>();
  private aborts = new Map<string, AbortController>();
  private paused = false;
  /** smoothed bytes per second, for "about N s left" */
  private rate = 0;
  private lastTick: { t: number; bytes: number } | null = null;
  private snap: { jobs: UploadJob[]; paused: boolean; etaSeconds: number | null } = { jobs: [], paused: false, etaSeconds: null };

  constructor(private draftId: () => string | null) {}

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  snapshot = () => this.snap;

  private emit() {
    const pending = this.jobs.filter((j) => j.status !== "done" && j.status !== "failed");
    const left = pending.reduce((s, j) => s + j.file.size * (1 - j.progress), 0);
    this.snap = { jobs: [...this.jobs], paused: this.paused, etaSeconds: this.rate > 0 && left > 0 ? Math.ceil(left / this.rate) : null };
    for (const l of this.listeners) l();
  }

  private patch(localId: string, p: Partial<UploadJob>) {
    this.jobs = this.jobs.map((j) => (j.localId === localId ? { ...j, ...p } : j));
    this.emit();
  }

  private sent(bytesNow: number) {
    const now = performance.now();
    if (this.lastTick && now > this.lastTick.t) {
      const inst = ((bytesNow - this.lastTick.bytes) / (now - this.lastTick.t)) * 1000;
      if (inst >= 0) this.rate = this.rate ? this.rate * 0.8 + inst * 0.2 : inst;
    }
    this.lastTick = { t: now, bytes: bytesNow };
  }
  private totalSent() {
    return this.jobs.reduce((s, j) => s + j.file.size * j.progress, 0);
  }

  /** Files already in the draft (a draft continued from another visit). */
  adopt(media: DraftMedia[]) {
    for (const m of media) {
      if (this.jobs.some((j) => j.mediaId === m.id)) continue;
      this.jobs.push({
        localId: m.id, file: new File([], "remote"), kind: m.kind, preview: m.thumbnail_url ?? m.url ?? "", posterBlob: null, width: m.width, height: m.height,
        durationMs: m.duration_ms, status: m.upload_status === "uploaded" ? "done" : "failed", progress: m.upload_status === "uploaded" ? 1 : 0,
        error: m.upload_status === "uploaded" ? null : "This upload didn't finish. Remove it and add it again.", mediaId: m.id, media: m,
      });
    }
    this.emit();
  }

  /** Check, preview and queue the picked files. Returns the reasons any were refused, for a toast each. */
  async add(files: File[], room: number): Promise<string[]> {
    const refused: string[] = [];
    for (const raw of files.slice(0, Math.max(0, room))) {
      const kind = kindOf(raw);
      if (!kind) {
        refused.push(`${raw.name}: photos must be JPG, PNG, WebP or HEIC, videos MP4 or MOV.`);
        continue;
      }
      let file: File;
      try {
        // iOS can take back a picked video's temporary copy: hold the bytes now (lib/storage/client-upload.ts)
        file = await holdPickedFile(raw);
      } catch (e) {
        refused.push(e instanceof Error ? e.message : "Couldn't read that file.");
        continue;
      }
      const localId = `local-${crypto.randomUUID()}`;
      const preview = URL.createObjectURL(file);
      this.jobs.push({ localId, file, kind, preview, posterBlob: null, width: null, height: null, durationMs: null, status: "preparing", progress: 0, error: null, mediaId: null, media: null });
      this.emit();
      if (kind === "video") {
        const [poster, ms] = await Promise.all([captureVideoPoster(file), videoDuration(file)]);
        const problem = mediaProblem({ kind, mime: file.type, sizeBytes: file.size, durationMs: ms });
        if (problem) {
          this.drop(localId);
          refused.push(`${raw.name}: ${problem}`);
          continue;
        }
        this.patch(localId, { posterBlob: poster.blob, preview: poster.blob ? URL.createObjectURL(poster.blob) : preview, width: poster.width, height: poster.height, durationMs: ms, status: "queued" });
      } else {
        const problem = mediaProblem({ kind, mime: file.type, sizeBytes: file.size });
        if (problem) {
          this.drop(localId);
          refused.push(`${raw.name}: ${problem}`);
          continue;
        }
        const size = await readImageSize(file).catch(() => null);
        this.patch(localId, { width: size?.w ?? null, height: size?.h ?? null, status: "queued" });
      }
    }
    if (files.length > room) refused.push(`A post can have up to 20 photos or videos. ${files.length - room} weren't added.`);
    void this.pump();
    return refused;
  }

  private drop(localId: string) {
    this.jobs = this.jobs.filter((j) => j.localId !== localId);
    this.emit();
  }

  /** Remove an item: its upload stops and the server forgets it. */
  async remove(localId: string) {
    const j = this.jobs.find((x) => x.localId === localId);
    this.aborts.get(localId)?.abort();
    this.drop(localId);
    if (j?.mediaId) await composeApi.removeMedia(j.mediaId).catch(() => null);
    void this.pump();
  }

  /** The tray's new order, applied locally at once. */
  reorder(localIds: string[]) {
    const by = new Map(this.jobs.map((j) => [j.localId, j]));
    this.jobs = localIds.map((id) => by.get(id)).filter((j): j is UploadJob => !!j);
    this.emit();
  }

  pause() {
    this.paused = true;
    for (const [id, c] of this.aborts) {
      c.abort();
      this.patch(id, { status: "paused" });
    }
    this.aborts.clear();
    this.emit();
  }

  resume() {
    this.paused = false;
    this.jobs = this.jobs.map((j) => (j.status === "paused" ? { ...j, status: "queued" } : j));
    this.emit();
    void this.pump();
  }

  retry(localId: string) {
    this.patch(localId, { status: "queued", error: null });
    void this.pump();
  }

  updateMedia(mediaId: string, media: DraftMedia) {
    this.jobs = this.jobs.map((j) => (j.mediaId === mediaId ? { ...j, media } : j));
    this.emit();
  }

  private async pump() {
    if (this.paused) return;
    const draftId = this.draftId();
    if (!draftId) return;
    const running = this.jobs.filter((j) => j.status === "uploading").length;
    const next = this.jobs.filter((j) => j.status === "queued").slice(0, Math.max(0, MAX_PARALLEL - running));
    for (const j of next) void this.run(j.localId, draftId);
  }

  private async run(localId: string, draftId: string) {
    const ctrl = new AbortController();
    this.aborts.set(localId, ctrl);
    this.patch(localId, { status: "uploading", error: null });
    try {
      let job = this.jobs.find((j) => j.localId === localId)!;
      let plan: UploadPlan | null = null;
      if (!job.mediaId) {
        const r = await composeApi.register(draftId, { kind: job.kind, mime: job.file.type, sizeBytes: job.file.size, width: job.width, height: job.height, durationMs: job.durationMs });
        this.patch(localId, { mediaId: r.media.id, media: r.media });
        plan = r.upload;
        job = this.jobs.find((j) => j.localId === localId)!;
      }
      const mediaId = job.mediaId!;
      const multipart = plan ? plan.mode === "multipart" : !!job.media?.upload_id;
      if (multipart) await this.sendPieces(localId, mediaId, ctrl.signal);
      else await this.sendWhole(localId, mediaId, plan?.mode === "single" ? plan.uploadUrl : null, ctrl.signal);

      // the video's own first frame, as its cover (an image upload of its own)
      let thumb: string | null = null;
      const poster = this.jobs.find((j) => j.localId === localId)?.posterBlob;
      if (poster) {
        thumb = await uploadPostMedia({ data: poster, kind: "image", ext: "jpg", contentType: "image/jpeg" }).catch(() => null);
      }
      const media = await composeApi.complete(mediaId, thumb);
      this.patch(localId, { status: "done", progress: 1, media });
    } catch (e) {
      if (ctrl.signal.aborted) return; // paused or removed
      const msg = e instanceof ComposeApiError || e instanceof UploadError || e instanceof Error ? e.message : "The upload stopped.";
      const job = this.jobs.find((j) => j.localId === localId);
      reportUploadFailure("compose-v2", e, job?.file);
      this.patch(localId, { status: "failed", error: msg });
    } finally {
      this.aborts.delete(localId);
      void this.pump();
    }
  }

  private async sendWhole(localId: string, mediaId: string, firstUrl: string | null, signal: AbortSignal) {
    const job = this.jobs.find((j) => j.localId === localId)!;
    let url = firstUrl ?? (await composeApi.freshPutLink(mediaId));
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await putSigned(url, job.file, { "Content-Type": job.file.type, "Cache-Control": "public, max-age=31536000, immutable" }, {
          signal,
          onProgress: (f) => {
            this.patch(localId, { progress: Math.min(0.99, f) });
            this.sent(this.totalSent());
          },
        });
        return;
      } catch (e) {
        if (signal.aborted || attempt === 2) throw e;
        await new Promise((r) => setTimeout(r, attempt === 0 ? 1500 : 4000));
        url = await composeApi.freshPutLink(mediaId);
      }
    }
  }

  private async sendPieces(localId: string, mediaId: string, signal: AbortSignal) {
    const job = this.jobs.find((j) => j.localId === localId)!;
    const { done, links } = await composeApi.partLinks(mediaId);
    const partBytes = 8 * 1024 * 1024;
    const total = Math.ceil(job.file.size / partBytes);
    const finished = new Set(done);
    const inFlight = new Map<number, number>();
    const progress = () => {
      const bytes = [...finished].reduce((s, n) => s + Math.min(partBytes, job.file.size - (n - 1) * partBytes), 0) + [...inFlight.values()].reduce((a, b) => a + b, 0);
      this.patch(localId, { progress: Math.min(0.99, bytes / job.file.size) });
      this.sent(this.totalSent());
    };
    progress();
    let queue = [...links];
    const worker = async () => {
      while (queue.length) {
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        const { n, url } = queue.shift()!;
        const blob = job.file.slice((n - 1) * partBytes, Math.min(job.file.size, n * partBytes));
        for (let attempt = 0; ; attempt++) {
          try {
            await putSigned(url, blob, {}, {
              signal,
              onProgress: (f) => {
                inFlight.set(n, f * blob.size);
                progress();
              },
            });
            break;
          } catch (e) {
            if (signal.aborted || attempt >= 3) throw e;
            // a dropped connection: wait for it, then send this piece again
            await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
          }
        }
        inFlight.delete(n);
        finished.add(n);
        progress();
      }
    };
    // up to 64 links come per request: keep asking until storage holds every piece
    for (let round = 0; round < 64 && finished.size < total; round++) {
      if (!queue.length) {
        const more = await composeApi.partLinks(mediaId);
        for (const n of more.done) finished.add(n);
        queue = more.links.filter((l) => !finished.has(l.n));
        if (!queue.length) break;
      }
      await Promise.all(Array.from({ length: Math.min(PART_PARALLEL, queue.length) }, worker));
    }
    if (finished.size < total) throw new Error("Some of the video is still uploading.");
  }
}
