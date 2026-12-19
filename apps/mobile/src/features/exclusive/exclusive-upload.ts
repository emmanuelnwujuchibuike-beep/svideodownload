/**
 * Uploading an Exclusive post's files from the phone, the website's way: each file goes straight into the creator's
 * own folder of the PRIVATE bucket (a five-minute signed link, or a link per piece for a big video), never through
 * our server and never to the public media host. A video also sends its first frame as a JPG: the server makes the
 * blurred preview non-subscribers see from it (lib/sub/blur-preview.ts), so nothing unblurred is ever public.
 */
import type { ExclusiveMediaInput } from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import * as VideoThumbnails from "expo-video-thumbnails";

import { put, retry, type PickedMedia } from "@/features/create/upload";
import { getApi } from "@/lib/api";

import { exclusiveFile, MULTIPART_OVER_BYTES, pieceOf } from "./exclusive-compose";

async function single(uri: string, kind: "image" | "video", ext: string, onSent?: (bytes: number) => void): Promise<string> {
  return retry(async () => {
    const link = await getApi().exclusiveUploadLink(kind, ext);
    await put(link.uploadUrl, uri, {}, onSent);
    return link.key;
  });
}

async function inPieces(m: PickedMedia, ext: string, onSent: (bytes: number) => void): Promise<string> {
  const api = getApi();
  const start = await api.exclusiveMultipart({ action: "start", ext, size: m.sizeBytes, contentType: m.mime });
  const src = new File(m.uri).open();
  let sent = 0;
  try {
    for (const [i, url] of start.parts.entries()) {
      const n = i + 1;
      const { start: at, length } = pieceOf(n, m.sizeBytes, start.partBytes);
      src.offset = at;
      const bytes = await src.readBytes(length);
      const piece = new File(Paths.cache, `frenz-ex-${start.uploadId.slice(0, 12)}-${n}.bin`);
      try {
        if (piece.exists) piece.delete();
        piece.create();
        piece.write(bytes);
        await retry(() => put(url, piece.uri, {}, (b) => onSent(sent + b)));
      } finally {
        if (piece.exists) piece.delete();
      }
      sent += length;
      onSent(sent);
    }
    await api.exclusiveMultipart({ action: "complete", key: start.key, uploadId: start.uploadId, parts: start.parts.length });
    return start.key;
  } catch (e) {
    await api.exclusiveMultipart({ action: "abort", key: start.key, uploadId: start.uploadId }).catch(() => undefined);
    throw e;
  } finally {
    src.close();
  }
}

/** Upload every file; `onProgress` gets 0–1 over all of them (by bytes). */
export async function uploadExclusiveMedia(files: PickedMedia[], onProgress: (fraction: number) => void): Promise<ExclusiveMediaInput[]> {
  const total = Math.max(1, files.reduce((n, f) => n + f.sizeBytes, 0));
  let done = 0;
  const out: ExclusiveMediaInput[] = [];
  for (const f of files) {
    const type = exclusiveFile(f.mime);
    if (!type) throw new Error("One of the files isn't a type Exclusive takes.");
    const report = (b: number) => onProgress(Math.min(0.98, (done + Math.min(b, f.sizeBytes)) / total));
    let thumbKey: string | undefined;
    if (type.kind === "video") {
      // the still the blurred public preview is made from (best effort: without it the tile is a plain lock)
      try {
        const still = await VideoThumbnails.getThumbnailAsync(f.uri, { time: 500, quality: 0.8 });
        thumbKey = await single(still.uri, "image", "jpg");
      } catch {
        thumbKey = undefined;
      }
    }
    const key = type.kind === "video" && f.sizeBytes > MULTIPART_OVER_BYTES ? await inPieces(f, type.ext, report) : await single(f.uri, type.kind, type.ext, report);
    done += f.sizeBytes;
    onProgress(Math.min(0.98, done / total));
    out.push({ key, kind: type.kind, width: f.width, height: f.height, ...(thumbKey ? { thumbKey } : {}) });
  }
  return out;
}
