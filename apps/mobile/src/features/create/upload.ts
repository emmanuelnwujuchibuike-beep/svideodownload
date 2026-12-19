/**
 * Create's uploads, the website's way, from the phone:
 *  - a post's file: registered on the draft (POST /api/compose/media), sent to its signed storage link, then
 *    confirmed (media/complete). A big video goes in 8 MB pieces; the phone reads one piece at a time from disk, so a
 *    long video never sits in memory, and a dropped piece is sent again.
 *  - a reel's or story's file: POST /api/uploads/presign, then a PUT to R2 (or the Supabase fallback the server picks).
 *  - a video's cover: its earliest frame that isn't dark (expo-video-thumbnails, cover-frame.ts), uploaded as a photo, so the feed always has a picture.
 * Uploads stream from the file on disk (expo-file-system's upload task), with real progress.
 */
import type { ComposeMedia, ComposeUploadPlan } from "@frenzsave/sdk";
import * as ImagePicker from "expo-image-picker";
import { File, Paths } from "expo-file-system";
import { createUploadTask, FileSystemUploadType } from "expo-file-system/legacy";
import * as VideoThumbnails from "expo-video-thumbnails";

import { getApi } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";

import { COVER_TIMES_MS, coverTimes, pickCover } from "./cover-frame";
import { extOf, kindOf, mimeOf, pieceRange, type MediaKind } from "./media-rules";

export interface PickedMedia {
  /** a local id for lists, before the server knows the file */
  localId: string;
  uri: string;
  mime: string;
  kind: MediaKind | null;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

const CACHE = "public, max-age=31536000, immutable";
/** The post-media bucket the server's Supabase fallback plans into (lib/storage/buckets POST_BUCKET). */
const POST_BUCKET = "post-media";

let seq = 0;
function toPicked(a: ImagePicker.ImagePickerAsset): PickedMedia {
  const mime = mimeOf({ mimeType: a.mimeType, fileName: a.fileName, uri: a.uri, type: a.type });
  let size = a.fileSize ?? 0;
  if (!size) {
    try {
      size = new File(a.uri).size ?? 0;
    } catch {
      size = 0;
    }
  }
  return {
    localId: `m${Date.now()}_${seq++}`,
    uri: a.uri,
    mime,
    kind: kindOf(mime),
    sizeBytes: size,
    width: a.width || null,
    height: a.height || null,
    durationMs: a.duration != null ? Math.round(a.duration) : null,
  };
}

/** The phone's picker: library (several at once for a post) or camera. Null when the person cancels. */
export async function pickMedia(opts: { source: "library" | "camera"; filter: "any" | "video" | "image"; max: number }): Promise<PickedMedia[] | null> {
  const mediaTypes: ImagePicker.MediaType[] = opts.filter === "video" ? ["videos"] : opts.filter === "image" ? ["images"] : ["images", "videos"];
  const common: ImagePicker.ImagePickerOptions = {
    mediaTypes,
    quality: 0.9,
    // HEIC and HEVC come back as JPEG and H.264 MP4/MOV, the types the website takes
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    videoMaxDuration: 600,
  };
  if (opts.source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error("Allow camera access for Frenz in Settings to take one.");
    const res = await ImagePicker.launchCameraAsync(common);
    return res.canceled ? null : res.assets.map(toPicked);
  }
  const res = await ImagePicker.launchImageLibraryAsync({ ...common, allowsMultipleSelection: opts.max > 1, selectionLimit: opts.max, orderedSelection: true });
  return res.canceled ? null : res.assets.map(toPicked);
}

/** PUT a file (or a piece written to disk) to a signed link, streamed from disk. */
export async function put(url: string, uri: string, headers: Record<string, string>, onProgress?: (sent: number) => void): Promise<void> {
  const task = createUploadTask(url, uri, { httpMethod: "PUT", uploadType: FileSystemUploadType.BINARY_CONTENT, headers }, (p) => onProgress?.(p.totalBytesSent));
  const res = await task.uploadAsync();
  if (!res || res.status < 200 || res.status >= 300) throw new Error(`upload ${res?.status ?? 0}`);
}

export async function retry<T>(job: (attempt: number) => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await job(attempt);
    } catch (e) {
      if (attempt >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}

/** Send a big video in pieces: ask which pieces storage lacks, write each to a scratch file, PUT it. */
async function sendPieces(mediaId: string, m: PickedMedia, partBytes: number, onProgress: (fraction: number) => void): Promise<void> {
  const api = getApi();
  const total = Math.ceil(m.sizeBytes / partBytes);
  const finished = new Set<number>();
  const src = new File(m.uri).open();
  try {
    for (let round = 0; round < 64 && finished.size < total; round++) {
      const { done, links } = await api.mediaPartLinks(mediaId);
      done.forEach((n) => finished.add(n));
      const todo = links.filter((l) => !finished.has(l.n));
      if (!todo.length) break;
      for (const { n, url } of todo) {
        const { start, length } = pieceRange(n, m.sizeBytes, partBytes);
        src.offset = start;
        const bytes = await src.readBytes(length);
        const piece = new File(Paths.cache, `frenz-piece-${mediaId}-${n}.bin`);
        try {
          if (piece.exists) piece.delete();
          piece.create();
          piece.write(bytes);
          await retry(() =>
            put(url, piece.uri, {}, (sent) => onProgress(Math.min(0.99, ((finished.size * partBytes) + sent) / m.sizeBytes))),
          );
        } finally {
          if (piece.exists) piece.delete();
        }
        finished.add(n);
        onProgress(Math.min(0.99, (finished.size * partBytes) / m.sizeBytes));
      }
    }
  } finally {
    src.close();
  }
  if (finished.size < total) throw new Error("Some of the video is still uploading. Try again.");
}

/** Upload a reel's or story's file (or a cover, or a chat attachment) and answer its public address. */
export async function uploadFile(uri: string, mime: string, kind: "image" | "video" | "audio" | "document", onProgress?: (fraction: number) => void, sizeBytes = 0, ext?: string): Promise<string> {
  const api = getApi();
  return retry(async () => {
    const plan = await api.presignUpload(kind, ext ?? extOf(mime));
    if (plan.backend === "r2") {
      await put(plan.uploadUrl, uri, { "Content-Type": mime, "Cache-Control": CACHE }, (sent) => sizeBytes && onProgress?.(Math.min(0.99, sent / sizeBytes)));
      return plan.publicUrl;
    }
    const sb = getSupabase();
    if (!sb) throw new Error("Sign in again to post.");
    const bytes = await (await fetch(uri)).arrayBuffer();
    const { error } = await sb.storage.from(POST_BUCKET).upload(plan.key, bytes, { upsert: true, contentType: mime, cacheControl: "31536000" });
    if (error) throw new Error("Upload failed. Try a smaller file.");
    return sb.storage.from(POST_BUCKET).getPublicUrl(plan.key).data.publicUrl;
  });
}

/**
 * Where a video's cover used to be taken from, in ms: half a second in, never the very first frame. Still the first
 * time tried; see cover-frame.ts for how a dark start is skipped (owner 2026-12-19: covers of videos that open on
 * black showed as black tiles in Explore and on Profile).
 */
export const COVER_AT_MS = COVER_TIMES_MS[0];

/**
 * A video's cover: the earliest early frame that isn't dark (cover-frame.ts), as a local JPEG. Frames are taken one
 * after another and the ones not chosen are deleted. Null when no frame could be taken.
 */
export async function grabCoverFrame(uri: string, durationMs?: number | null): Promise<string | null> {
  const frames: { uri: string; bytes: number }[] = [];
  for (const time of coverTimes(durationMs)) {
    try {
      const { uri: frame } = await VideoThumbnails.getThumbnailAsync(uri, { time, quality: 0.8 });
      frames.push({ uri: frame, bytes: sizeOfFrame(frame) });
    } catch {
      // past the end of a short clip, or an unreadable frame: try the next time
    }
  }
  if (frames.length === 0) {
    const first = await VideoThumbnails.getThumbnailAsync(uri, { time: 0, quality: 0.8 }).catch(() => null);
    return first?.uri ?? null;
  }
  const pick = pickCover(frames);
  for (const f of frames) if (f !== pick) dropFrame(f.uri);
  return pick?.uri ?? null;
}

function sizeOfFrame(uri: string): number {
  try {
    return new File(uri).size ?? 0;
  } catch {
    return 0;
  }
}

function dropFrame(uri: string): void {
  try {
    new File(uri).delete();
  } catch {
    // a leftover frame in the cache is harmless
  }
}

/** A video's cover frame, uploaded as its cover. Null when it can't be made (the post still goes out). */
export async function uploadVideoCover(uri: string, durationMs?: number | null): Promise<string | null> {
  try {
    const frame = await grabCoverFrame(uri, durationMs);
    return frame ? await uploadFile(frame, "image/jpeg", "image") : null;
  } catch {
    return null;
  }
}

/** Register, send and confirm one of a post's files. */
export async function uploadPostFile(draftId: string, m: PickedMedia, onProgress: (fraction: number) => void): Promise<ComposeMedia> {
  if (!m.kind) throw new Error("Please choose photos or videos.");
  const api = getApi();
  const { media, upload } = await api.registerMedia(draftId, { kind: m.kind, mime: m.mime, sizeBytes: m.sizeBytes, width: m.width, height: m.height, durationMs: m.durationMs });
  const plan: ComposeUploadPlan = upload;
  if (plan.mode === "multipart") {
    await sendPieces(media.id, m, plan.partBytes, onProgress);
  } else {
    let url = plan.uploadUrl;
    await retry(async (attempt) => {
      if (attempt > 0) url = await api.mediaPutLink(media.id);
      await put(url, m.uri, { "Content-Type": m.mime, "Cache-Control": CACHE }, (sent) => onProgress(Math.min(0.99, sent / Math.max(1, m.sizeBytes))));
    });
  }
  const cover = m.kind === "video" ? await uploadVideoCover(m.uri, m.durationMs) : null;
  const done = await api.completeMedia(media.id, cover);
  onProgress(1);
  return done;
}
