"use client";

import { beginCriticalActivity } from "@/lib/pwa/activity-lock";

/**
 * The browser half of a creative upload.
 *
 *   1. read the file LOCALLY (an object URL — nothing is downloaded or
 *      uploaded) for its size, dimensions and length, so a wrong file is
 *      refused before a single byte leaves the phone;
 *   2. for a video, draw one frame into a small WebP poster, so the preview
 *      and later the feed never have to load the video to show something;
 *   3. PUT the file straight to Supabase Storage with progress, holding the
 *      critical-activity lock so a new deploy's reload cannot kill it midway
 *      (the 2026-09-13 "stuck at 58%" lesson).
 *
 * The server never trusts any of these numbers — it re-reads the stored bytes.
 */

export interface LocalMedia {
  mediaType: "image" | "video";
  width: number;
  height: number;
  durationSeconds: number | null;
}

export function mediaTypeOf(file: File): "image" | "video" | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  return null;
}

/** Dimensions and length from the local file. Null when the browser cannot decode it. */
export function readLocalMedia(file: File, timeoutMs = 15_000): Promise<LocalMedia | null> {
  const kind = mediaTypeOf(file);
  if (!kind) return Promise.resolve(null);
  const url = URL.createObjectURL(file);
  return new Promise<LocalMedia | null>((resolve) => {
    let done = false;
    const finish = (v: LocalMedia | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve(v);
    };
    setTimeout(() => finish(null), timeoutMs);
    if (kind === "image") {
      const img = new Image();
      img.onload = () => finish({ mediaType: "image", width: img.naturalWidth, height: img.naturalHeight, durationSeconds: null });
      img.onerror = () => finish(null);
      img.src = url;
    } else {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.onloadedmetadata = () =>
        finish({ mediaType: "video", width: v.videoWidth, height: v.videoHeight, durationSeconds: Number.isFinite(v.duration) ? v.duration : null });
      v.onerror = () => finish(null);
      v.src = url;
    }
  });
}

/** One frame of a local video as a small WebP (JPEG where WebP encoding is missing). */
export function posterFromVideo(file: File, maxWidth = 640): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  return new Promise<Blob | null>((resolve) => {
    let done = false;
    const finish = (b: Blob | null) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(url);
      resolve(b);
    };
    setTimeout(() => finish(null), 15_000);
    const v = document.createElement("video");
    v.preload = "auto";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(0.5, (Number.isFinite(v.duration) ? v.duration : 1) / 2);
    };
    v.onseeked = () => {
      const scale = Math.min(1, maxWidth / Math.max(1, v.videoWidth));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext("2d");
      if (!ctx) return finish(null);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      // Safari cannot encode WebP and silently hands back a PNG (a live cover was 418 KB, 2026-10-12): JPEG instead
      c.toBlob((b) => (b && b.type === "image/webp" ? finish(b) : c.toBlob((j) => finish(j), "image/jpeg", 0.8)), "image/webp", 0.75);
    };
    v.onerror = () => finish(null);
    v.src = url;
  });
}

/** A canvas as a WebP (JPEG where WebP encoding is missing — Safari hands back a PNG otherwise). */
function canvasBlob(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => c.toBlob((b) => (b && b.type === "image/webp" ? resolve(b) : c.toBlob((j) => resolve(j), "image/jpeg", 0.85)), "image/webp", 0.82));
}

/**
 * The frame a video element is showing now, as the ad's cover (owner, 2026-12-03: "the video should show the video cover
 * and user should be able to select video cover"). Up to 960 px wide, so the cover stays sharp in the Apps Studio card
 * and well under the server's 600 KB poster limit.
 */
export function coverFromVideoFrame(v: HTMLVideoElement, maxWidth = 960): Promise<Blob | null> {
  if (!v.videoWidth || !v.videoHeight) return Promise.resolve(null);
  const scale = Math.min(1, maxWidth / v.videoWidth);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(v.videoWidth * scale));
  c.height = Math.max(1, Math.round(v.videoHeight * scale));
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(v, 0, 0, c.width, c.height);
  return canvasBlob(c);
}

/** A picture the advertiser chose as the video's cover, resized the same way. */
export function coverFromImage(file: File, maxWidth = 960): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  return new Promise<Blob | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d");
      URL.revokeObjectURL(url);
      if (!ctx) return resolve(null);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      void canvasBlob(c).then(resolve);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** PUT to a signed upload URL with progress. Resolves true only on a 2xx. */
export function putWithProgress(opts: { url: string; body: Blob; contentType: string; onProgress?: (fraction: number) => void; signal?: AbortSignal }): Promise<boolean> {
  const end = beginCriticalActivity();
  return new Promise<boolean>((resolve) => {
    const settle = (ok: boolean) => {
      end();
      resolve(ok);
    };
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", opts.url, true);
    xhr.setRequestHeader("content-type", opts.contentType);
    xhr.setRequestHeader("x-upsert", "true");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => settle(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => settle(false);
    xhr.onabort = () => settle(false);
    opts.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    try {
      xhr.send(opts.body);
    } catch {
      settle(false);
    }
  });
}
