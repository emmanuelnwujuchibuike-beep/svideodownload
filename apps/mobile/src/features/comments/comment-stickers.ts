/**
 * Comment stickers, the website's set (lib/social/stickers.ts — a test keeps the two lists equal) plus the rules for
 * video stickers a member makes (lib/social/video-stickers.ts, POST /api/stickers/video). A sticker is its own
 * comment: the id goes in the comment's sticker slot, an emoji id or `vs:<uuid>` for a video sticker.
 */
export interface CommentSticker {
  id: string;
  glyph: string;
  label: string;
  group: "reactions" | "love" | "hype" | "fun" | "support";
}

export const STICKERS: CommentSticker[] = [
  { id: "haha", glyph: "😂", label: "Haha", group: "reactions" },
  { id: "wow", glyph: "😮", label: "Wow", group: "reactions" },
  { id: "mindblown", glyph: "🤯", label: "Mind blown", group: "reactions" },
  { id: "cry", glyph: "😭", label: "Crying", group: "reactions" },
  { id: "think", glyph: "🤔", label: "Thinking", group: "reactions" },
  { id: "eyes", glyph: "👀", label: "Eyes", group: "reactions" },
  { id: "heart", glyph: "❤️", label: "Love", group: "love" },
  { id: "heart-eyes", glyph: "😍", label: "Heart eyes", group: "love" },
  { id: "hearts", glyph: "🥰", label: "Adore", group: "love" },
  { id: "kiss", glyph: "😘", label: "Kiss", group: "love" },
  { id: "sparkling-heart", glyph: "💖", label: "Sparkle heart", group: "love" },
  { id: "fire", glyph: "🔥", label: "Fire", group: "hype" },
  { id: "hundred", glyph: "💯", label: "100", group: "hype" },
  { id: "clap", glyph: "👏", label: "Clap", group: "hype" },
  { id: "raised-hands", glyph: "🙌", label: "Hands up", group: "hype" },
  { id: "rocket", glyph: "🚀", label: "Rocket", group: "hype" },
  { id: "trophy", glyph: "🏆", label: "Trophy", group: "hype" },
  { id: "crown", glyph: "👑", label: "Crown", group: "hype" },
  { id: "party", glyph: "🥳", label: "Party", group: "fun" },
  { id: "cool", glyph: "😎", label: "Cool", group: "fun" },
  { id: "wink", glyph: "😉", label: "Wink", group: "fun" },
  { id: "star-struck", glyph: "🤩", label: "Star-struck", group: "fun" },
  { id: "goat", glyph: "🐐", label: "GOAT", group: "fun" },
  { id: "sparkles", glyph: "✨", label: "Sparkles", group: "fun" },
  { id: "thumbs-up", glyph: "👍", label: "Nice", group: "support" },
  { id: "muscle", glyph: "💪", label: "Strong", group: "support" },
  { id: "pray", glyph: "🙏", label: "Thank you", group: "support" },
  { id: "gift", glyph: "🎁", label: "Gift", group: "support" },
  { id: "rose", glyph: "🌹", label: "Rose", group: "support" },
  { id: "salute", glyph: "🫡", label: "Salute", group: "support" },
];

export const STICKER_GROUPS: { key: CommentSticker["group"]; label: string }[] = [
  { key: "reactions", label: "Reactions" },
  { key: "love", label: "Love" },
  { key: "hype", label: "Hype" },
  { key: "fun", label: "Fun" },
  { key: "support", label: "Support" },
];

const BY_ID = new Map(STICKERS.map((s) => [s.id, s]));

export function stickerGlyph(id: string | null | undefined): string | null {
  return id ? (BY_ID.get(id)?.glyph ?? null) : null;
}

export const isVideoStickerId = (id: string | null | undefined): boolean => !!id && /^vs:[0-9a-f-]{36}$/i.test(id);

/** A voice comment is at most 3 minutes (the website's lib/media/comment-recording.ts). */
export const COMMENT_VOICE_MAX_MS = 180_000;

/** A video sticker: at most this long and this big on its longest side (the server's own limits). */
export const VIDEO_STICKER_MAX_MS = 3_300;
export const VIDEO_STICKER_MIN_MS = 200;
export const VIDEO_STICKER_MAX_EDGE = 640;

export function videoStickerProblem(v: { durationMs: number | null; width: number | null; height: number | null }): string | null {
  if (!v.durationMs || v.durationMs < VIDEO_STICKER_MIN_MS) return "That clip is too short for a sticker.";
  if (v.durationMs > VIDEO_STICKER_MAX_MS) return "A sticker can be up to 3 seconds. Trim the clip and try again.";
  if (!v.width || !v.height || v.width < 32 || v.height < 32) return "That clip is too small for a sticker.";
  if (v.width > VIDEO_STICKER_MAX_EDGE || v.height > VIDEO_STICKER_MAX_EDGE) return "That clip is too big for a sticker. Record a shorter, smaller one.";
  return null;
}
