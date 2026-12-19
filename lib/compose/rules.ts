import { z } from "zod";

/**
 * Create Post (owner brief 2026-11-06, migration 0326): the rules the composer and the server share. Pure and
 * client-safe, so the browser refuses a bad file before uploading it and the server refuses the same file if the browser
 * is bypassed.
 */

export const MAX_ITEMS = 20;
export const CAPTION_MAX = 2200;
export const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024;
export const VIDEO_MAX_MS = 10 * 60 * 1000;
/** Videos from this size go up in resumable pieces (R2 multipart); smaller files are one PUT. */
export const MULTIPART_FROM_BYTES = 24 * 1024 * 1024;
/** One piece. R2's floor is 5 MB for every piece but the last. */
export const PART_BYTES = 8 * 1024 * 1024;

export const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heic", "image/gif": "gif" };
export const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov" };

export type MediaKind = "image" | "video" | "gif";

export interface MediaMeta {
  kind: MediaKind;
  mime: string;
  sizeBytes: number;
  durationMs?: number | null;
}

/** Why a file can't be posted, in words for the member, or null when it can. */
export function mediaProblem(m: MediaMeta): string | null {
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

export const extensionFor = (mime: string): string => IMAGE_TYPES[mime.toLowerCase()] ?? VIDEO_TYPES[mime.toLowerCase()] ?? "bin";

/* ─────────────────────────────── the caption ─────────────────────────────── */

// A # straight after a letter, &, / or = is part of a word, an HTML entity or a link (site.com/#top), never a tag.
// Marks (\p{M}) belong to the word, so Yoruba and other tone-marked tags stay whole.
const TAG_RE = /(^|[^\p{L}\p{M}\p{N}_&/=])#([\p{L}\p{M}\p{N}_]{1,50})/gu;
const MENTION_RE = /(^|[^\p{L}\p{N}_.@])@([a-zA-Z0-9_.]{1,30})/gu;

/** The #tags (lower-case, unique, at most 30) and @handles (lower-case, unique, at most 20) a caption names. */
export function parseCaption(text: string): { hashtags: string[]; mentions: string[] } {
  const tags = new Set<string>();
  const handles = new Set<string>();
  for (const m of text.matchAll(TAG_RE)) {
    if (tags.size >= 30) break;
    tags.add(m[2]!.toLowerCase());
  }
  for (const m of text.matchAll(MENTION_RE)) {
    if (handles.size >= 20) break;
    handles.add(m[2]!.replace(/\.+$/, "").toLowerCase());
  }
  return { hashtags: [...tags], mentions: [...handles].filter(Boolean) };
}

/* ─────────────────────────────── the draft ─────────────────────────────── */

export const AUDIENCES = ["public", "frenz", "close_friends", "subscribers", "only_me"] as const;
export type Audience = (typeof AUDIENCES)[number];
export const RATIOS = ["1:1", "4:5", "9:16", "16:9"] as const;

const uuid = z.string().uuid();
const httpsUrl = z.string().trim().max(500).regex(/^https:\/\//);

export const pollSchema = z
  .object({
    options: z.array(z.string().trim().min(1).max(60)).min(2).max(4),
    durationHours: z.union([z.literal(1), z.literal(24), z.literal(72), z.literal(168)]),
  })
  .strict();

export const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("link"), url: httpsUrl, title: z.string().trim().max(120).optional() }).strict(),
  z.object({ type: z.literal("product"), name: z.string().trim().min(1).max(80), priceCents: z.number().int().min(0).max(100_000_000), currency: z.string().length(3), url: httpsUrl.optional() }).strict(),
  z.object({ type: z.literal("countdown"), title: z.string().trim().min(1).max(60), endsAt: z.string().datetime() }).strict(),
  z.object({ type: z.literal("event"), title: z.string().trim().min(1).max(80), startsAt: z.string().datetime(), place: z.string().trim().max(120).optional() }).strict(),
]);

/** Everything a draft can hold besides its media. Every field optional: autosave sends only what changed. */
export const draftFieldsSchema = z
  .object({
    caption: z.string().max(CAPTION_MAX),
    audience: z.enum(AUDIENCES),
    aspectRatio: z.enum(RATIOS),
    albumId: uuid.nullable(),
    locationId: uuid.nullable(),
    soundId: uuid.nullable(),
    soundStartMs: z.number().int().min(0).max(VIDEO_MAX_MS).nullable(),
    feeling: z.string().trim().min(1).max(40).nullable(),
    poll: pollSchema.nullable(),
    block: blockSchema.nullable(),
    taggedUserIds: z.array(uuid).max(20),
    collaboratorIds: z.array(uuid).max(3),
    scheduledAt: z.string().datetime().nullable(),
    allowComments: z.boolean(),
    allowSaving: z.boolean(),
    allowRemix: z.boolean(),
    hideLikeCount: z.boolean(),
    paidPartnership: z.boolean(),
    /** Mature (posts.is_nsfw): covered for anyone who hasn't turned mature posts on. Sexual content is never allowed. */
    mature: z.boolean(),
    shareToStory: z.boolean(),
    shareToCloseFriends: z.boolean(),
    shareToReels: z.boolean(),
  })
  .partial()
  .strict();
export type DraftFields = z.infer<typeof draftFieldsSchema>;

/** A scheduled time is at least 10 minutes and at most 30 days away. */
export function scheduleProblem(iso: string, now = Date.now()): string | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "Pick a time.";
  if (t < now + 10 * 60_000) return "Schedule it at least 10 minutes from now.";
  if (t > now + 30 * 86_400_000) return "You can schedule up to 30 days ahead.";
  return null;
}

/* ─────────────────────────────── edits ─────────────────────────────── */

export const FILTERS = ["original", "vivid", "cinema", "lagos", "cool", "mono", "fade"] as const;
const adjust = z.number().int().min(-50).max(50);
const unit = z.number().min(0).max(1);

/** The non-destructive edits of one item (brief 3.3). The server renders them after publish. */
export const editsSchema = z
  .object({
    filter: z.enum(FILTERS),
    filter_strength: unit,
    adjust: z.object({ brightness: adjust, contrast: adjust, saturation: adjust, warmth: adjust, vignette: adjust, sharpen: adjust }).partial().strict(),
    crop: z.object({ x: unit, y: unit, w: unit, h: unit, rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), flip_h: z.boolean(), straighten: z.number().min(-45).max(45) }).partial().strict(),
    trim: z.object({ start_ms: z.number().int().min(0), end_ms: z.number().int().min(1000) }).strict(),
    cover_ms: z.number().int().min(0),
    overlays: z
      .array(
        z.object({
          type: z.literal("text"),
          text: z.string().trim().min(1).max(120),
          font: z.enum(["bold", "classic", "typewriter", "neon", "serif"]),
          color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
          bg: z.boolean(),
          x: unit,
          y: unit,
          scale: z.number().min(0.2).max(5),
          rotate: z.number().min(-180).max(180),
        }).strict(),
      )
      .max(10),
  })
  .partial()
  .strict()
  .refine((e) => !e.trim || e.trim.end_ms - e.trim.start_ms >= 1000, { message: "A trimmed clip is at least 1 second." });
export type Edits = z.infer<typeof editsSchema>;

export const peopleTagsSchema = z.array(z.object({ user_id: uuid, x: unit, y: unit }).strict()).max(20);

/* ───────────────────── captions and alt text, without a model ───────────────────── */
/*
  Owner, 2026-11-06: "Don't use any Claude model for prompt, use an already made automated prompt". So suggestions come
  from written templates, filled with what the post really has: its place, its feeling, the tags the member already
  uses. Three styles, as the brief asks. A seed rotates the wording, so "Regenerate" gives a different set.
*/
export interface CaptionInput {
  caption?: string;
  place?: string | null;
  feeling?: string | null;
  kind?: "photo" | "video" | "photos";
  tags?: string[];
}
export type CaptionStyle = "playful" | "story" | "question";

const PLAYFUL = [
  "Main character energy{at}",
  "Caught in 4K{at}",
  "No filter needed{at}… okay, maybe one",
  "Saving this one for the memories{at}",
  "Plot twist: it was even better in person{at}",
];
const STORY = [
  "A little moment I didn't want to forget{at}.",
  "Some days just feel right{at}. This was one of them.",
  "Looking back at this one and smiling{at}.",
  "Not every moment needs a reason. This one just felt like mine{at}.",
];
const QUESTION = [
  "Which one is your favourite?",
  "Would you go here with me{q}?",
  "Be honest: how many times would you replay this?",
  "What would you caption this?",
];

const pick = (list: string[], seed: number) => list[((seed % list.length) + list.length) % list.length]!;

/** Exactly three suggestions, each under 220 characters with at most 3 hashtags. */
export function suggestCaptions(input: CaptionInput, seed = 0): { text: string; style: CaptionStyle }[] {
  const place = input.place?.trim() || null;
  const feelingText = input.feeling?.trim() ? ` feeling ${input.feeling.trim().toLowerCase()}` : "";
  const at = place ? ` in ${place}` : feelingText;
  const tags = (input.tags ?? []).slice(0, 3).map((t) => `#${t}`).join(" ");
  const fill = (s: string) => s.replace("{at}", at).replace("{q}", place ? ` to ${place}` : "");
  const out: { text: string; style: CaptionStyle }[] = [
    { text: fill(pick(PLAYFUL, seed)), style: "playful" },
    { text: fill(pick(STORY, seed + 1)), style: "story" },
    { text: fill(pick(input.kind === "photos" ? QUESTION : QUESTION.slice(1), seed + 2)), style: "question" },
  ];
  return out.map((c) => ({ ...c, text: (tags ? `${c.text} ${tags}` : c.text).slice(0, 219) }));
}

/** A plain, factual description from what is known for certain: never a guess at who or what is in it. */
export function altTextFor(m: { kind: MediaKind; width?: number | null; height?: number | null; durationMs?: number | null; position: number; total: number; author?: string | null }): string {
  const shape = m.width && m.height ? (m.width > m.height * 1.15 ? "landscape " : m.height > m.width * 1.15 ? "portrait " : "square ") : "";
  const what = m.kind === "video" ? `${shape}video${m.durationMs ? `, ${Math.max(1, Math.round(m.durationMs / 1000))} seconds long` : ""}` : m.kind === "gif" ? "animated GIF" : `${shape}photo`;
  const of = m.total > 1 ? ` ${m.position + 1} of ${m.total}` : "";
  const by = m.author ? ` shared by ${m.author}` : "";
  return `A ${what}${of}${by}.`.replace(/\s+/g, " ").slice(0, 250);
}
