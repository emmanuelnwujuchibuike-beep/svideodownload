/**
 * Picking and uploading what a chat sends: photos and videos (library or camera), files, audio files, a voice note,
 * your location. Each file goes to the same storage as the website (POST /api/uploads/presign, Bearer) and is then
 * named in the message (POST /api/messages `attachments`). Nothing is sent until the upload has finished.
 */
import type { ChatAttachmentInput, ChatShareMeta } from "@frenzsave/sdk";
import * as DocumentPicker from "expo-document-picker";
import * as Location from "expo-location";

import { pickMedia, uploadFile, uploadVideoCover } from "@/features/create/upload";

import { attachProblem, extOfName, kindForMime, MAX_ATTACHMENTS, mimeFor, type AttachKind } from "./attach-rules";

/** A file on this phone, waiting to be (or being) sent. */
export interface LocalAttachment {
  key: string;
  uri: string;
  mime: string;
  kind: AttachKind;
  name: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform?: number[];
  /** Set once uploaded, so a retry doesn't upload it again. */
  sent?: ChatAttachmentInput;
}

let seq = 0;
const keyOf = () => `a${Date.now().toString(36)}${seq++}`;

/** Files that can't go out, with the reason for the first. */
export class AttachError extends Error {}

function check(list: LocalAttachment[]): LocalAttachment[] {
  if (list.length > MAX_ATTACHMENTS) throw new AttachError(`You can send up to ${MAX_ATTACHMENTS} files at once.`);
  for (const a of list) {
    const problem = attachProblem(a.mime, a.sizeBytes);
    if (problem) throw new AttachError(problem);
  }
  return list;
}

/** Photos and videos from the library (several) or one from the camera. Null when cancelled. */
export async function pickChatMedia(source: "library" | "camera"): Promise<LocalAttachment[] | null> {
  const picked = await pickMedia({ source, filter: "any", max: MAX_ATTACHMENTS });
  if (!picked) return null;
  return check(
    picked.map((m, i) => ({
      key: keyOf(),
      uri: m.uri,
      mime: m.mime,
      kind: (m.kind ?? kindForMime(m.mime) ?? "image") as AttachKind,
      name: `${m.kind ?? "photo"}-${i + 1}`,
      sizeBytes: m.sizeBytes,
      width: m.width,
      height: m.height,
      durationMs: m.durationMs,
    })),
  );
}

/** Files (PDF, Office, ZIP, text) or audio files from the phone or a cloud drive. Null when cancelled. */
export async function pickChatFiles(what: "document" | "audio"): Promise<LocalAttachment[] | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: what === "audio" ? "audio/*" : "*/*", multiple: true, copyToCacheDirectory: true });
  if (res.canceled || !res.assets.length) return null;
  return check(
    res.assets.map((f) => {
      const mime = mimeFor(f.name, f.mimeType);
      return { key: keyOf(), uri: f.uri, mime, kind: kindForMime(mime) ?? "document", name: f.name, sizeBytes: f.size ?? 0, width: null, height: null, durationMs: null };
    }),
  );
}

/** A recorded voice note, ready to send. */
export function voiceNote(uri: string, durationMs: number, waveform: number[]): LocalAttachment {
  // both phones record AAC in an MPEG-4 file (.m4a)
  return { key: keyOf(), uri, mime: "audio/mp4", kind: "audio", name: "voice-note.m4a", sizeBytes: 0, width: null, height: null, durationMs, waveform };
}

/** Upload one file (and a video's cover); answers what the message names. */
export async function uploadAttachment(a: LocalAttachment, onProgress: (fraction: number) => void): Promise<ChatAttachmentInput> {
  if (a.sent) return a.sent;
  const url = await uploadFile(a.uri, a.mime, a.kind, onProgress, a.sizeBytes, a.kind === "document" || a.kind === "audio" ? extOfName(a.name) : undefined);
  const thumb = a.kind === "video" ? await uploadVideoCover(a.uri, a.durationMs) : null;
  return {
    mediaKind: a.kind,
    mediaUrl: url,
    ...(thumb ? { thumbnailUrl: thumb } : {}),
    ...(a.width ? { mediaWidth: Math.round(a.width) } : {}),
    ...(a.height ? { mediaHeight: Math.round(a.height) } : {}),
    ...(a.durationMs && a.durationMs > 0 ? { durationMs: Math.round(a.durationMs) } : {}),
    ...(a.waveform?.length ? { waveform: a.waveform.slice(0, 200) } : {}),
    ...(a.kind === "document" || a.kind === "audio" ? { filename: a.name.slice(0, 255) } : {}),
    mimeType: a.mime,
    ...(a.sizeBytes > 0 ? { sizeBytes: a.sizeBytes } : {}),
  };
}

/** Where you are now, with a short place name when the phone can find one. Asks for permission the first time. */
export async function currentPlace(): Promise<Extract<ChatShareMeta, { kind: "location" }>> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) throw new AttachError("Allow location access for Frenz in Settings to share where you are.");
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const { latitude: lat, longitude: lng } = pos.coords;
  let label: string | null = null;
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (a) label = [a.name && a.name !== a.street ? a.name : null, a.street, a.city ?? a.subregion, a.country].filter(Boolean).slice(0, 3).join(", ") || null;
  } catch {
    label = null;
  }
  return { kind: "location", lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, label: label ? label.slice(0, 200) : null };
}
