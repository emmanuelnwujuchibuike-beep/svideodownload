/**
 * Posting to Exclusive from the app (owner 2026-12-19: "build exclusive posting in the app"): the rules the
 * composer checks before it uploads anything. The server checks them all again (lib/sub/posts.ts createSubPost):
 * files only from the creator's own private folder, read back and type-checked, 1–10 of them, a plain caption.
 *
 * App Review: this screen never names a price or a way to buy. It says who can see the post, nothing more.
 */
export const EXCLUSIVE_MAX_MEDIA = 10;
export const EXCLUSIVE_CAPTION_MAX = 2200;
/** Over this a video goes up in pieces (the website's multipart), so a dropped connection resends one piece. */
export const MULTIPART_OVER_BYTES = 64 * 1024 * 1024;

/** The file types the server takes for Exclusive (lib/sub/posts.ts IMAGE_EXT / VIDEO_EXT). */
const IMAGE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif" };
const VIDEO_EXT: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };

export function exclusiveFile(mime: string): { kind: "image" | "video"; ext: string } | null {
  const m = mime.toLowerCase();
  if (IMAGE_EXT[m]) return { kind: "image", ext: IMAGE_EXT[m] };
  if (VIDEO_EXT[m]) return { kind: "video", ext: VIDEO_EXT[m] };
  return null;
}

export function captionProblem(caption: string): string | null {
  const t = caption.trim();
  if (t.length > EXCLUSIVE_CAPTION_MAX) return `Keep the caption to ${EXCLUSIVE_CAPTION_MAX.toLocaleString("en-US")} characters.`;
  if (/[<>]/.test(t)) return "The caption can't contain < or >.";
  return null;
}

export function composeProblem(files: { mime: string }[], caption: string): string | null {
  if (!files.length) return "Add a photo or video.";
  if (files.length > EXCLUSIVE_MAX_MEDIA) return `Add up to ${EXCLUSIVE_MAX_MEDIA} photos or videos.`;
  if (files.some((f) => !exclusiveFile(f.mime))) return "One of the files isn't a type Exclusive takes (photos: JPG, PNG, WebP, GIF; videos: MP4, MOV, WebM).";
  return captionProblem(caption);
}

/** The pieces a video of this size goes up in (every piece but the last is exactly partBytes, R2's rule). */
export function pieceOf(n: number, size: number, partBytes: number): { start: number; length: number } {
  const start = (n - 1) * partBytes;
  return { start, length: Math.max(0, Math.min(partBytes, size - start)) };
}

export type Audience = "locked" | "hidden";
export type Blur = "light" | "medium" | "strong";

export const AUDIENCE_HELP: Record<Audience, string> = {
  locked: "Everyone sees a blurred preview; only your subscribers can open it.",
  hidden: "Only your subscribers know this post exists.",
};

/** The content rule, shown above Post every time. */
export const EXCLUSIVE_POST_RULE = "Sexual or explicit content isn't allowed on Frenz and is removed. Mark violence, strong language and other 18+ themes as Mature.";
