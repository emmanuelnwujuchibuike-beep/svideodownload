/**
 * What Create accepts, copied from the website (lib/compose/rules.ts for posts; features/create/composer-core.ts for
 * reels and stories) and kept pure so it's tested: media-rules.test.ts imports the server's rules and fails if a
 * limit or type here drifts. The server checks again; these only stop an upload that would certainly be refused.
 */
export type MediaKind = "image" | "video" | "gif";

export const MAX_ITEMS = 20;
export const CAPTION_MAX = 2200;
export const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const VIDEO_MAX_MS = 10 * 60 * 1000;
/** A post video this big goes up in pieces (the server decides; this only predicts it for the progress line). */
export const MULTIPART_FROM_BYTES = 24 * 1024 * 1024;
export const PART_BYTES = 8 * 1024 * 1024;
/** Reels and stories: the website composer's cap (composer-core MAX_BYTES). */
export const STORY_MAX_BYTES = 100 * 1024 * 1024;

export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heic", "image/gif": "gif" };
export const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov" };

const BY_EXT: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", gif: "image/gif", mp4: "video/mp4", mov: "video/quicktime", m4v: "video/mp4" };

/** The file's type: what the picker said, else its name's extension. */
export function mimeOf(a: { mimeType?: string | null; fileName?: string | null; uri: string; type?: string | null }): string {
  if (a.mimeType) return a.mimeType.toLowerCase();
  const ext = (a.fileName ?? a.uri).split("?")[0]!.split(".").pop()?.toLowerCase() ?? "";
  return BY_EXT[ext] ?? (a.type === "video" ? "video/mp4" : "image/jpeg");
}

export function kindOf(mime: string): MediaKind | null {
  const m = mime.toLowerCase();
  if (VIDEO_TYPES[m]) return "video";
  if (IMAGE_TYPES[m]) return m === "image/gif" ? "gif" : "image";
  return null;
}

export const extOf = (mime: string): string => IMAGE_TYPES[mime.toLowerCase()] ?? VIDEO_TYPES[mime.toLowerCase()] ?? "bin";

/** The website's words for a file a post can't take, or null (lib/compose/rules mediaProblem). */
export function mediaProblem(m: { kind: MediaKind; mime: string; sizeBytes: number; durationMs?: number | null }): string | null {
  const mime = m.mime.toLowerCase();
  if (m.kind === "video") {
    if (!VIDEO_TYPES[mime]) return "Videos must be MP4 or MOV.";
    if (!(m.sizeBytes > 0) || m.sizeBytes > VIDEO_MAX_BYTES) return "That video is bigger than 2 GB.";
    if (m.durationMs != null && m.durationMs > VIDEO_MAX_MS) return "Videos can be up to 10 minutes long.";
    return null;
  }
  if (!IMAGE_TYPES[mime]) return "Photos must be JPG, PNG, WebP or HEIC.";
  if (!(m.sizeBytes > 0) || m.sizeBytes > IMAGE_MAX_BYTES) return "That photo is bigger than 30 MB.";
  return null;
}

/** A reel or story file: one photo or video up to 100 MB (a reel must be a video). */
export function storyProblem(m: { kind: MediaKind | null; sizeBytes: number }, reel: boolean): string | null {
  if (!m.kind) return "Please choose a photo or video.";
  if (reel && m.kind !== "video") return "Reels are videos — pick a video to continue.";
  if (m.sizeBytes > STORY_MAX_BYTES) return "That file is bigger than 100 MB.";
  return null;
}

/** Byte ranges for piece n (1-based) of a file sent in PART_BYTES pieces. */
export function pieceRange(n: number, size: number, partBytes = PART_BYTES): { start: number; length: number } {
  const start = (n - 1) * partBytes;
  return { start, length: Math.max(0, Math.min(partBytes, size - start)) };
}

/** Earliest a post can be scheduled (10 min) and latest (30 days), as on the website. */
export function scheduleProblem(iso: string, now = Date.now()): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "Pick a time.";
  if (t < now + 10 * 60_000) return "Schedule it at least 10 minutes from now.";
  if (t > now + 30 * 86_400_000) return "You can schedule up to 30 days ahead.";
  return null;
}

/** A new composer-session id, the website's shape (cd_ + 32 hex). */
export function newClientDraftId(rand: () => number = Math.random): string {
  let hex = "";
  for (let i = 0; i < 32; i++) hex += Math.floor(rand() * 16).toString(16);
  return `cd_${hex}`;
}

/** A reel's caption: the website's lib/social/caption limits. */
export const REEL_CAPTION_MAX_CHARS = 3000;
export const REEL_CAPTION_MAX_WORDS = 250;
/** A story's caption (the website's story composer input). */
export const STORY_CAPTION_MAX = 300;

export const countWords = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** Keep at most `max` words, as the website's clampWords does (the rest is cut, spacing kept). */
export function clampWords(s: string, max = REEL_CAPTION_MAX_WORDS): string {
  if (countWords(s) <= max) return s;
  const m = s.match(new RegExp(`^\\s*(?:\\S+\\s+){${max - 1}}\\S+`));
  return m ? m[0] : s;
}
