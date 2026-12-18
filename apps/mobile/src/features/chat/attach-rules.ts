/**
 * What a chat can send, the same as the website (lib/social/message-media.ts — a test keeps the two equal): which
 * files, how big, and a voice note's bars. Pure, for tests. The server checks all of it again.
 */
export type AttachKind = "image" | "video" | "audio" | "document";

export const MAX_ATTACHMENTS = 10;

export const MAX_BYTES: Record<AttachKind, number> = {
  image: 25 * 1024 * 1024,
  video: 200 * 1024 * 1024,
  audio: 20 * 1024 * 1024,
  document: 50 * 1024 * 1024,
};

export const ALLOWED: Record<AttachKind, string[]> = {
  image: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic"],
  video: ["video/mp4", "video/webm", "video/quicktime"],
  audio: ["audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/x-m4a"],
  document: [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/zip",
    "application/x-zip-compressed",
    "application/x-rar-compressed",
    "text/plain",
    "text/csv",
  ],
};

/** A file's type from its name, for pickers that don't say (or say something generic). */
const BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  rar: "application/x-rar-compressed",
  txt: "text/plain",
  csv: "text/csv",
  mp3: "audio/mpeg",
  m4a: "audio/x-m4a",
  aac: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  webm: "audio/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

export function extOfName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "bin" : name.slice(dot + 1).toLowerCase().slice(0, 5);
}

/** The type to send: the picker's, unless it is missing or generic, then the name's. */
export function mimeFor(name: string, given: string | null | undefined): string {
  const g = (given ?? "").toLowerCase();
  if (g && g !== "application/octet-stream" && kindForMime(g)) return g;
  return BY_EXT[extOfName(name)] ?? (g || "application/octet-stream");
}

export function kindForMime(mime: string): AttachKind | null {
  for (const k of Object.keys(ALLOWED) as AttachKind[]) if (ALLOWED[k].includes(mime)) return k;
  return null;
}

/** Why a file can't be sent, in plain words; null when it can. */
export function attachProblem(mime: string, sizeBytes: number): string | null {
  const kind = kindForMime(mime);
  if (!kind) return "Frenz can't send this type of file. Try a photo, video, PDF, Office file, ZIP or text file.";
  if (sizeBytes > MAX_BYTES[kind]) return `That file is too big. ${kind === "document" ? "Files" : kind === "image" ? "Photos" : kind === "video" ? "Videos" : "Audio"} can be up to ${formatBytes(MAX_BYTES[kind])}.`;
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A voice note's length as m:ss. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const VOICE_BARS = 46;
export const VOICE_MIN_MS = 800;
export const VOICE_MAX_MS = 5 * 60_000;

/**
 * A voice note's bars from the recorder's levels (dBFS, about -60 quiet to 0 loud): `bars` values from 6 to 100,
 * each the loudest moment in its slice — the website's scale, so a note sent from the app looks the same there.
 */
export function waveformFrom(levels: number[], bars: number = VOICE_BARS): number[] {
  if (!levels.length) return Array.from({ length: bars }, () => 30);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars));
    let peak = -160;
    for (let j = from; j < to && j < levels.length; j++) peak = Math.max(peak, levels[j]!);
    const v = Math.round(((Math.min(0, Math.max(-60, peak)) + 60) / 60) * 100);
    out.push(Math.max(6, v));
  }
  return out;
}
