import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";

import { normalizeCaption } from "@/lib/social/caption";
import { bustHomeFeedCache } from "@/lib/social/home-feed";
import { checkStoryVideo } from "@/lib/social/story-media";
import { isOwnUpload, storageBasesFromEnv } from "@/lib/storage/owned-media";
import {
  abortPublicMultipart,
  completePublicMultipart,
  deleteR2,
  hasR2,
  headR2,
  presignPublicPart,
  presignR2Put,
  publicMultipartParts,
  putR2,
  r2KeyOfPublicUrl,
  r2PublicUrl,
  startPublicMultipart,
} from "@/lib/storage/r2";
import { getSubSettings } from "@/lib/sub/server";

import {
  altTextFor,
  draftFieldsSchema,
  editsSchema,
  extensionFor,
  MAX_ITEMS,
  mediaProblem,
  MULTIPART_FROM_BYTES,
  parseCaption,
  PART_BYTES,
  peopleTagsSchema,
  scheduleProblem,
  type DraftFields,
  type Edits,
  type MediaKind,
} from "./rules";

/**
 * Create Post, the server side (owner brief 2026-11-06, migration 0326). A draft is composed in post_drafts and
 * post_draft_media, written by the server only. Publish turns it into the real posts row, exactly once.
 *
 * 🔴 Every function takes the signed-in member's id from the route and checks ownership itself: a draft id or media id
 * from the browser is only ever a pointer, never a permission.
 */
type Db = SupabaseClient;

/**
 * Text-only and poll-only posts — ON (owner, 2026-11-27: "when I create a post it doesn't post only caption, it should").
 * The feed, the profile grid and the post viewer have rendered `media_kind = 'text'` since migration 0128 (2026-08-23,
 * Story Studio's write-ups); this switch was the only thing refusing them here.
 */
export const TEXT_ONLY_POSTS = true;

export class ComposeError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ComposeError";
  }
}
const refuse = (code: string, status: number, message: string): never => {
  throw new ComposeError(code, status, message);
};

export interface DraftMedia {
  id: string;
  position: number;
  kind: MediaKind;
  mime: string | null;
  size_bytes: number | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
  storage_key: string | null;
  url: string | null;
  thumbnail_url: string | null;
  cover_url: string | null;
  upload_status: "pending" | "uploading" | "uploaded" | "failed";
  edits: Edits;
  alt_text: string | null;
  alt_text_auto: boolean;
  people_tags: { user_id: string; x: number; y: number }[];
  upload_id: string | null;
}
export interface Draft {
  id: string;
  client_draft_id: string;
  fields: DraftFields;
  status: "open" | "publishing" | "published" | "discarded";
  post_id: string | null;
  updated_at: string;
  media: DraftMedia[];
}

const MEDIA_COLS = "id, position, kind, mime, size_bytes, width, height, duration_ms, storage_key, url, thumbnail_url, cover_url, upload_status, edits, alt_text, alt_text_auto, people_tags, upload_id";
const DRAFT_COLS = "id, client_draft_id, fields, status, post_id, updated_at";

async function loadDraft(db: Db, userId: string, draftId: string): Promise<Draft> {
  const { data, error } = await db.from("post_drafts").select(DRAFT_COLS).eq("id", draftId).eq("owner_id", userId).maybeSingle();
  if (error) throw new Error(`post_drafts: ${error.message}`);
  if (!data) refuse("not_found", 404, "That draft is gone.");
  const { data: media } = await db.from("post_draft_media").select(MEDIA_COLS).eq("draft_id", draftId).order("position", { ascending: true });
  return { ...(data as Omit<Draft, "media">), media: (media ?? []) as DraftMedia[] };
}

const openOnly = (d: Draft) => {
  if (d.status !== "open") refuse("not_open", 409, d.status === "published" ? "This post is already published." : "This draft can't be changed now.");
};

/* ─────────────────────────────── drafts ─────────────────────────────── */

/** The draft for this client id, made if it does not exist yet. Safe to call twice: a retry finds the same one. */
export async function openDraft(db: Db, userId: string, clientDraftId: string): Promise<Draft> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(clientDraftId)) refuse("bad_request", 400, "Invalid draft.");
  await db.from("post_drafts").upsert({ owner_id: userId, client_draft_id: clientDraftId }, { onConflict: "owner_id,client_draft_id", ignoreDuplicates: true });
  const { data } = await db.from("post_drafts").select("id").eq("owner_id", userId).eq("client_draft_id", clientDraftId).maybeSingle();
  if (!data) throw new Error("draft not created");
  return loadDraft(db, userId, data.id as string);
}

/** The member's most recent open draft that holds something, for "Continue your draft?". */
export async function latestDraft(db: Db, userId: string): Promise<Draft | null> {
  const { data } = await db.from("post_drafts").select("id, fields").eq("owner_id", userId).eq("status", "open").order("updated_at", { ascending: false }).limit(5);
  for (const row of (data ?? []) as { id: string; fields: DraftFields }[]) {
    const d = await loadDraft(db, userId, row.id);
    if (d.media.length || d.fields.caption?.trim() || d.fields.poll) return d;
  }
  return null;
}

/** Autosave: merge what changed into the draft. Unknown or malformed fields are refused as a whole. */
export async function updateDraft(db: Db, userId: string, draftId: string, patch: unknown): Promise<Draft> {
  const parsed = draftFieldsSchema.safeParse(patch);
  if (!parsed.success) refuse("validation_failed", 400, parsed.error?.issues[0]?.message ?? "Check the post details.");
  const d = await loadDraft(db, userId, draftId);
  openOnly(d);
  const fields = { ...d.fields, ...parsed.data! };
  const { error } = await db.from("post_drafts").update({ fields }).eq("id", draftId).eq("owner_id", userId).eq("status", "open");
  if (error) throw new Error(`post_drafts update: ${error.message}`);
  return { ...d, fields };
}

/** Discard: the draft, and every file it uploaded that no published post uses. */
export async function discardDraft(db: Db, userId: string, draftId: string): Promise<void> {
  const d = await loadDraft(db, userId, draftId);
  if (d.status === "published") refuse("not_open", 409, "This post is already published.");
  await db.from("post_drafts").update({ status: "discarded" }).eq("id", draftId).eq("owner_id", userId);
  await Promise.all(d.media.map((m) => dropMediaFiles(m)));
  await db.from("post_draft_media").delete().eq("draft_id", draftId);
}

async function dropMediaFiles(m: DraftMedia): Promise<void> {
  if (m.storage_key && m.upload_id && m.upload_status !== "uploaded") await abortPublicMultipart(m.storage_key, m.upload_id).catch(() => null);
  for (const key of [m.storage_key, r2KeyOfPublicUrl(m.thumbnail_url), r2KeyOfPublicUrl(m.cover_url)]) {
    if (key && key.startsWith(`${keyOwner(m)}/`)) await deleteR2(key).catch(() => null);
  }
}
const keyOwner = (m: DraftMedia) => m.storage_key?.split("/")[0] ?? "";

/* ─────────────────────────────── media ─────────────────────────────── */

export interface RegisterInput {
  kind: MediaKind;
  mime: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  durationMs?: number | null;
}
export type UploadPlan =
  | { mode: "single"; uploadUrl: string; publicUrl: string }
  | { mode: "multipart"; uploadId: string; partBytes: number; parts: number; publicUrl: string };

/** Add an item to the draft and hand back where its bytes go: one PUT, or resumable pieces for a big video. */
export async function registerMedia(db: Db, userId: string, draftId: string, input: RegisterInput): Promise<{ media: DraftMedia; upload: UploadPlan }> {
  if (!hasR2) refuse("unavailable", 503, "Uploads aren't available right now.");
  const problem = mediaProblem(input);
  if (problem) refuse("bad_file", 400, problem);
  const d = await loadDraft(db, userId, draftId);
  openOnly(d);
  if (d.media.length >= MAX_ITEMS) refuse("too_many", 400, `A post can have up to ${MAX_ITEMS} photos or videos.`);

  const id = randomUUID();
  const key = `${userId}/posts/${draftId}/${id}/original.${extensionFor(input.mime)}`;
  const multipart = input.kind === "video" && input.sizeBytes >= MULTIPART_FROM_BYTES;
  const uploadId = multipart ? await startPublicMultipart(key, input.mime) : null;
  const row = {
    id, draft_id: draftId, owner_id: userId, position: d.media.length, kind: input.kind, mime: input.mime, size_bytes: Math.round(input.sizeBytes),
    width: input.width ?? null, height: input.height ?? null, duration_ms: input.durationMs ?? null, storage_key: key, upload_status: "uploading", upload_id: uploadId,
  };
  const { data, error } = await db.from("post_draft_media").insert(row).select(MEDIA_COLS).single();
  if (error || !data) {
    if (uploadId) await abortPublicMultipart(key, uploadId);
    // two items picked at the same instant can claim one position: the second simply tries again
    if (error?.code === "23505") refuse("busy", 409, "Adding another item — try again.");
    throw new Error(`post_draft_media insert: ${error?.message}`);
  }
  const publicUrl = r2PublicUrl(key);
  const upload: UploadPlan = uploadId
    ? { mode: "multipart", uploadId, partBytes: PART_BYTES, parts: Math.ceil(input.sizeBytes / PART_BYTES), publicUrl }
    : { mode: "single", uploadUrl: (await presignR2Put(key, 15 * 60)).uploadUrl, publicUrl };
  return { media: data as DraftMedia, upload };
}

/**
 * An item the SERVER puts in the draft (a GIF picked from search): its bytes are copied into our own storage first, so a
 * post never makes its viewers' browsers fetch from another site, and it is uploaded the moment it exists.
 */
export async function addServerMedia(
  db: Db,
  userId: string,
  draftId: string,
  input: { kind: MediaKind; mime: string; bytes: Uint8Array; width?: number | null; height?: number | null },
): Promise<DraftMedia> {
  const problem = mediaProblem({ kind: input.kind, mime: input.mime, sizeBytes: input.bytes.byteLength });
  if (problem) refuse("bad_file", 400, problem);
  const d = await loadDraft(db, userId, draftId);
  openOnly(d);
  if (d.media.length >= MAX_ITEMS) refuse("too_many", 400, `A post can have up to ${MAX_ITEMS} photos or videos.`);
  const id = randomUUID();
  const key = `${userId}/posts/${draftId}/${id}/original.${extensionFor(input.mime)}`;
  const url = await putR2(key, input.bytes, input.mime);
  const { data, error } = await db
    .from("post_draft_media")
    .insert({
      id, draft_id: draftId, owner_id: userId, position: d.media.length, kind: input.kind, mime: input.mime, size_bytes: input.bytes.byteLength,
      width: input.width ?? null, height: input.height ?? null, storage_key: key, url, thumbnail_url: url, upload_status: "uploaded",
      alt_text: altTextFor({ kind: input.kind, width: input.width, height: input.height, position: d.media.length, total: d.media.length + 1 }), alt_text_auto: true,
    })
    .select(MEDIA_COLS)
    .single();
  if (error || !data) {
    await deleteR2(key).catch(() => null);
    throw new Error(`post_draft_media insert: ${error?.message}`);
  }
  return data as DraftMedia;
}

async function ownMedia(db: Db, userId: string, mediaId: string): Promise<DraftMedia & { draft_id: string }> {
  const { data } = await db.from("post_draft_media").select(`${MEDIA_COLS}, draft_id`).eq("id", mediaId).eq("owner_id", userId).maybeSingle();
  if (!data) refuse("not_found", 404, "That item is gone.");
  return data as DraftMedia & { draft_id: string };
}

/**
 * Links for the pieces still to send. A RESUMED upload asks storage which pieces it already holds and gets links only for
 * the rest, so a dropped connection costs at most the piece that was in flight.
 */
export async function partLinks(db: Db, userId: string, mediaId: string, wanted?: number[]): Promise<{ done: number[]; links: { n: number; url: string }[] }> {
  const m = await ownMedia(db, userId, mediaId);
  if (!m.storage_key || !m.upload_id || m.upload_status !== "uploading") refuse("not_open", 409, "This item isn't uploading.");
  const total = Math.ceil(Number(m.size_bytes) / PART_BYTES);
  const done = await publicMultipartParts(m.storage_key!, m.upload_id!);
  const want = (wanted?.length ? wanted : Array.from({ length: total }, (_, i) => i + 1)).filter((n) => Number.isInteger(n) && n >= 1 && n <= total && !done.includes(n)).slice(0, 64);
  const links = await Promise.all(want.map(async (n) => ({ n, url: await presignPublicPart(m.storage_key!, m.upload_id!, n) })));
  return { done, links };
}

/** A new single-PUT link, for a retry after the first one expired. */
export async function freshPutLink(db: Db, userId: string, mediaId: string): Promise<string> {
  const m = await ownMedia(db, userId, mediaId);
  if (!m.storage_key || m.upload_id || m.upload_status !== "uploading") refuse("not_open", 409, "This item isn't uploading.");
  return (await presignR2Put(m.storage_key!, 15 * 60)).uploadUrl;
}

/**
 * The bytes are in storage: checked FROM STORAGE (the object exists and is the size registered), never from the
 * browser's word. Then the item is ready to publish, with a written description until the member writes their own.
 */
export async function completeMedia(db: Db, userId: string, mediaId: string, extra: { thumbnailUrl?: string | null; author?: string | null } = {}): Promise<DraftMedia> {
  const m = await ownMedia(db, userId, mediaId);
  if (m.upload_status === "uploaded") return m;
  if (!m.storage_key) refuse("not_open", 409, "This item isn't uploading.");
  if (m.upload_id) {
    const total = Math.ceil(Number(m.size_bytes) / PART_BYTES);
    if (!(await completePublicMultipart(m.storage_key!, m.upload_id, total))) refuse("incomplete", 409, "Some of the video is still uploading.");
  }
  const head = await headR2(m.storage_key!);
  if (!head) refuse("incomplete", 409, "The upload hasn't arrived yet. Try again.");
  if (m.size_bytes && Math.abs(head!.size - Number(m.size_bytes)) > 1024) refuse("bad_file", 400, "The file that arrived isn't the one you picked. Add it again.");

  const bases = storageBasesFromEnv();
  const thumb = extra.thumbnailUrl && isOwnUpload(extra.thumbnailUrl, userId, "image", bases) ? extra.thumbnailUrl : null;
  const { count } = await db.from("post_draft_media").select("id", { count: "exact", head: true }).eq("draft_id", m.draft_id);
  const patch = {
    upload_status: "uploaded",
    url: r2PublicUrl(m.storage_key!),
    ...(thumb ? { thumbnail_url: thumb } : {}),
    // never over a description the member wrote
    ...(!m.alt_text ? { alt_text: altTextFor({ kind: m.kind, width: m.width, height: m.height, durationMs: m.duration_ms, position: m.position, total: count ?? 1, author: extra.author }), alt_text_auto: true } : {}),
  };
  const { data, error } = await db.from("post_draft_media").update(patch).eq("id", mediaId).eq("owner_id", userId).select(MEDIA_COLS).single();
  if (error || !data) throw new Error(`post_draft_media complete: ${error?.message}`);
  return data as DraftMedia;
}

/** Edits, alt text, people on the photo, the cover: each optional, each checked. */
export async function updateMedia(
  db: Db,
  userId: string,
  mediaId: string,
  input: { edits?: unknown; altText?: string | null; peopleTags?: unknown; coverUrl?: string | null; thumbnailUrl?: string | null },
): Promise<DraftMedia> {
  const m = await ownMedia(db, userId, mediaId);
  const d = await loadDraft(db, userId, m.draft_id);
  openOnly(d);
  const patch: Record<string, unknown> = {};
  if (input.edits !== undefined) {
    const e = editsSchema.safeParse(input.edits);
    if (!e.success) refuse("validation_failed", 400, e.error.issues[0]?.message ?? "Those edits can't be saved.");
    if (e.data!.trim && m.duration_ms && e.data!.trim.end_ms > m.duration_ms + 500) refuse("validation_failed", 400, "The trim goes past the end of the video.");
    patch.edits = e.data;
  }
  if (input.altText !== undefined) {
    const t = input.altText?.trim() ?? "";
    if (t.length > 1000) refuse("validation_failed", 400, "Alt text can be up to 1,000 characters.");
    patch.alt_text = t || null;
    patch.alt_text_auto = false;
  }
  if (input.peopleTags !== undefined) {
    const p = peopleTagsSchema.safeParse(input.peopleTags);
    if (!p.success) refuse("validation_failed", 400, "Check the people tagged.");
    patch.people_tags = p.data;
  }
  const bases = storageBasesFromEnv();
  for (const [field, col] of [["coverUrl", "cover_url"], ["thumbnailUrl", "thumbnail_url"]] as const) {
    const v = input[field];
    if (v === undefined) continue;
    if (v !== null && !isOwnUpload(v, userId, "image", bases)) refuse("bad_file", 400, "That cover can't be used. Upload it again.");
    patch[col] = v;
  }
  if (!Object.keys(patch).length) return m;
  const { data, error } = await db.from("post_draft_media").update(patch).eq("id", mediaId).eq("owner_id", userId).select(MEDIA_COLS).single();
  if (error || !data) throw new Error(`post_draft_media update: ${error?.message}`);
  return data as DraftMedia;
}

export async function removeMedia(db: Db, userId: string, mediaId: string): Promise<void> {
  const m = await ownMedia(db, userId, mediaId);
  const d = await loadDraft(db, userId, m.draft_id);
  openOnly(d);
  await db.from("post_draft_media").delete().eq("id", mediaId).eq("owner_id", userId);
  await dropMediaFiles(m);
  // close the gap, so positions stay 0..n-1
  const rest = d.media.filter((x) => x.id !== mediaId).map((x) => x.id);
  if (rest.length) await db.rpc("reorder_draft_media", { p_user: userId, p_draft_id: m.draft_id, p_order: rest });
}

export async function reorderMedia(db: Db, userId: string, draftId: string, order: string[]): Promise<void> {
  const { data, error } = await db.rpc("reorder_draft_media", { p_user: userId, p_draft_id: draftId, p_order: order });
  if (error) throw new Error(`reorder: ${error.message}`);
  if (data !== true) refuse("bad_request", 400, "That order doesn't match the post's items.");
}

/* ─────────────────────────────── publish ─────────────────────────────── */

const visibilityFor = (audience: string) => (audience === "public" ? "public" : "private");
const needsRender = (e: Edits) =>
  (!!e.filter && e.filter !== "original") || !!(e.adjust && Object.values(e.adjust).some((v) => v)) || !!e.crop || !!e.trim || !!e.overlays?.length;

export interface PublishResult {
  postId: string;
  status: "published" | "scheduled" | "processing";
  already?: boolean;
  storySkipped?: string;
}

/**
 * Publish a draft, exactly once. The draft is CLAIMED first (open → publishing), so a double tap or a retry can never make
 * two posts: the second call finds the first's post. Anything that fails after the claim puts the draft back as it was
 * and removes the half-made post.
 */
export async function publishDraft(db: Db, userId: string, draftId: string): Promise<PublishResult> {
  const { data: claimed } = await db.from("post_drafts").update({ status: "publishing" }).eq("id", draftId).eq("owner_id", userId).eq("status", "open").select("id").maybeSingle();
  if (!claimed) {
    const d = await loadDraft(db, userId, draftId);
    if (d.status === "published" && d.post_id) {
      const { data: p } = await db.from("posts").select("status").eq("id", d.post_id).maybeSingle();
      return { postId: d.post_id, status: ((p?.status as PublishResult["status"]) ?? "published"), already: true };
    }
    refuse("busy", 409, d.status === "publishing" ? "Already posting…" : "This draft can't be posted.");
  }
  let postId: string | null = null;
  try {
    const d = await loadDraft(db, userId, draftId);
    const result = await writePost(db, userId, d);
    postId = result.postId;
    await db.from("post_drafts").update({ status: "published", post_id: postId }).eq("id", draftId);
    if (result.status === "published") {
      const live = await onPostPublished(db, postId);
      return { ...result, ...(live.storySkipped ? { storySkipped: live.storySkipped } : {}) };
    }
    return result;
  } catch (e) {
    if (postId) await db.from("posts").delete().eq("id", postId);
    await db.from("post_drafts").update({ status: "open", post_id: null }).eq("id", draftId);
    throw e;
  }
}

async function writePost(db: Db, userId: string, d: Draft): Promise<PublishResult> {
  const f = d.fields;
  const caption = normalizeCaption(f.caption ?? "");
  if (d.media.some((m) => m.upload_status !== "uploaded" || !m.url)) refuse("uploading", 409, "Hang on, still uploading.");
  if (!d.media.length) {
    if (!TEXT_ONLY_POSTS) refuse("needs_media", 400, "Add a photo or video to post.");
    if (!caption && !f.poll) refuse("empty", 400, "Write something or add a photo or video.");
  }
  if (f.scheduledAt) {
    const p = scheduleProblem(f.scheduledAt);
    if (p) refuse("bad_schedule", 400, p);
  }
  const singleVideo = d.media.length === 1 && d.media[0]!.kind === "video";
  if (f.shareToReels && !singleVideo) refuse("bad_request", 400, "Only a single video can go to Reels.");

  const { data: prof } = await db.from("profiles").select("handle, display_name, is_suspended").eq("id", userId).maybeSingle();
  if (!prof?.handle) refuse("no_profile", 403, "Finish setting up your profile to post.");
  if (prof!.is_suspended) refuse("suspended", 403, "Your account can't post right now.");
  if (f.audience === "subscribers" && !(await getSubSettings(userId)).active) refuse("not_creator", 403, "Turn on Exclusive to post for subscribers.");

  const first = d.media[0];
  const rendering = d.media.some((m) => needsRender(m.edits ?? {}));
  const status: PublishResult["status"] = f.scheduledAt ? "scheduled" : rendering ? "processing" : "published";
  // a post with no media is a write-up: the `frenz:text:` stand-in source every text post uses (lib/social/posts.ts),
  // one per draft, so the (publisher, source hash) dedupe never mistakes two "gm" posts for the same link
  const sourceUrl = first?.url ?? `frenz:text:${d.id}`;
  const cover = first ? (first.kind === "video" ? (first.cover_url ?? first.thumbnail_url) : first.url) : null;

  const row = {
    publisher_id: userId,
    source_url: sourceUrl,
    source_url_hash: createHash("sha256").update(sourceUrl).digest("hex"),
    platform: "frenz",
    // 'text' when there is no media — the kind the feed card, profile grid and viewer branch on (migration 0128);
    // 'image' here painted a picture box with nothing in it
    media_kind: !first ? "text" : first.kind === "video" ? "video" : "image",
    title: caption,
    media_url: first?.url ?? null,
    thumbnail_url: cover,
    media_width: first?.width ?? null,
    media_height: first?.height ?? null,
    visibility: visibilityFor(f.audience ?? "public"),
    audience: f.audience ?? "public",
    status,
    scheduled_at: f.scheduledAt ?? null,
    format: f.shareToReels && singleVideo ? "reel" : "feed",
    aspect_ratio: f.aspectRatio ?? "4:5",
    album_id: f.albumId ?? null,
    location_id: f.locationId ?? null,
    feeling: f.feeling ?? null,
    block: f.block ?? null,
    sound_id: f.soundId ?? null,
    sound_start_ms: f.soundId ? (f.soundStartMs ?? 0) : null,
    allow_comments: f.allowComments ?? true,
    allow_saving: f.allowSaving ?? true,
    allow_remix: f.allowRemix ?? true,
    hide_like_count: f.hideLikeCount ?? false,
    paid_partnership: f.paidPartnership ?? false,
    is_nsfw: f.mature ?? false,
    client_draft_id: d.client_draft_id,
  };
  const { data: post, error } = await db.from("posts").insert(row).select("id").single();
  if (error || !post) {
    // the same draft already made a post (a retry that lost its claim): that post is the answer
    if (error?.code === "23505") {
      const { data: prior } = await db.from("posts").select("id, status").eq("publisher_id", userId).eq("client_draft_id", d.client_draft_id).maybeSingle();
      if (prior) return { postId: prior.id as string, status: prior.status as PublishResult["status"], already: true };
    }
    throw new Error(`posts insert: ${error?.message}`);
  }
  const postId = post.id as string;

  if (d.media.length) {
    const { data: rows, error: me } = await db
      .from("post_media")
      .insert(d.media.map((m, idx) => ({
        post_id: postId, idx, media_kind: m.kind === "video" ? "video" : "image", media_url: m.url, thumbnail_url: m.kind === "video" ? (m.cover_url ?? m.thumbnail_url) : m.url,
        media_width: m.width, media_height: m.height, edits: m.edits ?? {}, alt_text: m.alt_text, alt_text_auto: m.alt_text_auto, duration_ms: m.duration_ms, mime: m.mime,
        size_bytes: m.size_bytes, cover_url: m.cover_url, processing_state: needsRender(m.edits ?? {}) ? "processing" : "ready",
      })))
      .select("id, idx");
    if (me || !rows) throw new Error(`post_media insert: ${me?.message}`);
    const byIdx = new Map((rows as { id: string; idx: number }[]).map((r) => [r.idx, r.id]));
    const jobs = d.media.flatMap((m, idx) => (needsRender(m.edits ?? {}) ? [{ post_media_id: byIdx.get(idx)!, post_id: postId, kind: m.kind === "video" ? "video_render" : "image_render" }] : []));
    if (jobs.length) await db.from("media_jobs").insert(jobs);
    const tags = d.media.flatMap((m, idx) => (m.people_tags ?? []).map((t) => ({ media_id: byIdx.get(idx)!, user_id: t.user_id, x: t.x, y: t.y })));
    const allowedTags = await notBlockedBy(db, userId, tags.map((t) => t.user_id));
    const mediaTags = tags.filter((t) => allowedTags.has(t.user_id));
    if (mediaTags.length) await db.from("post_media_tags").insert(mediaTags);
  }

  await writeRelations(db, userId, postId, caption, f);
  return { postId, status };
}

/** The ids among `ids` who have not blocked the author and whom the author has not blocked. */
async function notBlockedBy(db: Db, userId: string, ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)].filter((id) => id !== userId);
  if (!unique.length) return new Set();
  const { data } = await db.from("blocks").select("blocker_id, blocked_id").or(`and(blocker_id.eq.${userId},blocked_id.in.(${unique.join(",")})),and(blocked_id.eq.${userId},blocker_id.in.(${unique.join(",")}))`);
  const blocked = new Set(((data ?? []) as { blocker_id: string; blocked_id: string }[]).map((b) => (b.blocker_id === userId ? b.blocked_id : b.blocker_id)));
  return new Set(unique.filter((id) => !blocked.has(id)));
}

async function writeRelations(db: Db, userId: string, postId: string, caption: string, f: DraftFields): Promise<void> {
  const { hashtags, mentions } = parseCaption(caption);
  if (hashtags.length) {
    await db.from("hashtags").upsert(hashtags.map((tag) => ({ tag })), { onConflict: "tag", ignoreDuplicates: true });
    const { data: tagRows } = await db.from("hashtags").select("id").in("tag", hashtags);
    if (tagRows?.length) await db.from("post_hashtags").insert((tagRows as { id: string }[]).map((t) => ({ post_id: postId, hashtag_id: t.id })));
  }
  if (mentions.length) {
    const { data: people } = await db.from("profiles").select("id, handle").in("handle", mentions).eq("is_suspended", false);
    const allowed = await notBlockedBy(db, userId, ((people ?? []) as { id: string }[]).map((p) => p.id));
    if (allowed.size) await db.from("post_mentions").insert([...allowed].map((user_id) => ({ post_id: postId, user_id })));
  }
  const tagged = await notBlockedBy(db, userId, f.taggedUserIds ?? []);
  if (tagged.size) await db.from("post_tagged_users").insert([...tagged].map((user_id) => ({ post_id: postId, user_id })));
  const collab = await notBlockedBy(db, userId, (f.collaboratorIds ?? []).slice(0, 3));
  if (collab.size) await db.from("post_collaborators").insert([...collab].map((user_id) => ({ post_id: postId, user_id, invited_by: userId, role: "co_author", status: "pending" })));
  if (f.poll) {
    const { data: poll, error } = await db
      .from("post_polls")
      .insert({ post_id: postId, owner_id: userId, closes_at: new Date(Date.now() + f.poll.durationHours * 3_600_000).toISOString() })
      .select("id")
      .single();
    if (error || !poll) throw new Error(`post_polls: ${error?.message}`);
    await db.from("poll_options").insert(f.poll.options.map((label, position) => ({ poll_id: poll.id, position, label })));
  }
}

/**
 * Everything that happens when a post goes live: now, after processing, or at its scheduled time
 * (lib/creator/schedule.ts calls this for the posts it publishes). The people mentioned, tagged and invited are told, and
 * "Also share to your story" makes the story. Each step on its own: a failed notification never unpublishes a post.
 */
export async function onPostPublished(db: Db, postId: string): Promise<{ storySkipped?: string }> {
  const { data: post } = await db.from("posts").select("id, publisher_id, title, media_url, media_kind, thumbnail_url, status, audience").eq("id", postId).maybeSingle();
  if (!post || post.status !== "published") return {};
  const author = post.publisher_id as string;
  const [mentions, tagged, collab, draft] = await Promise.all([
    db.from("post_mentions").select("user_id").eq("post_id", postId),
    db.from("post_tagged_users").select("user_id").eq("post_id", postId),
    db.from("post_collaborators").select("user_id").eq("post_id", postId).eq("status", "pending"),
    db.from("post_drafts").select("fields").eq("post_id", postId).maybeSingle(),
  ]);
  const notes: { user_id: string; actor_id: string; type: string; post_id: string }[] = [];
  const seen = new Set<string>();
  const add = (rows: { user_id: string }[] | null, type: string) => {
    for (const r of rows ?? []) {
      if (r.user_id === author || seen.has(`${r.user_id}:${type}`)) continue;
      seen.add(`${r.user_id}:${type}`);
      notes.push({ user_id: r.user_id, actor_id: author, type, post_id: postId });
    }
  };
  // a restricted post only notifies the people who can see it
  const canSee = async (rows: { user_id: string }[] | null) => {
    const out: { user_id: string }[] = [];
    for (const r of rows ?? []) {
      const { data: ok } = await db.rpc("can_view_post", { p_post_id: postId, p_viewer: r.user_id });
      if (ok === true) out.push(r);
    }
    return out;
  };
  add(await canSee(mentions.data as { user_id: string }[] | null), "mention");
  add(await canSee(tagged.data as { user_id: string }[] | null), "tag");
  add(collab.data as { user_id: string }[] | null, "invite");
  if (notes.length) await db.from("notifications").insert(notes).then(() => null, () => null);

  let storySkipped: string | undefined;
  const fields = (draft.data?.fields ?? {}) as DraftFields;
  // a story has no cover for mature content: a mature post never goes to stories
  const wantsStory = !fields.mature && (fields.shareToStory || fields.shareToCloseFriends) && post.media_url && (post.audience === "public" || fields.shareToCloseFriends);
  // a story video is checked from the file, as /api/stories does (60 s, a codec every phone plays): the post never waits on it
  const storyVideo = wantsStory && post.media_kind === "video" ? await checkStoryVideo(post.media_url as string) : { ok: true as const };
  if (wantsStory && !storyVideo.ok) storySkipped = storyVideo.message;
  let story: { id: string; audience: "everyone" | "close_friends" } | null = null;
  if (wantsStory && storyVideo.ok) {
    const storyAudience = fields.shareToCloseFriends ? "close_friends" : "everyone";
    const { data: made, error } = await db
      .from("stories")
      .insert({
        user_id: author, media_url: post.media_url, media_kind: post.media_kind === "video" ? "video" : "image", caption: (post.title as string) || null,
        thumbnail_url: post.media_kind === "video" ? post.thumbnail_url : null, audience: storyAudience, source_post_id: postId,
      })
      .select("id")
      .maybeSingle();
    if (error) storySkipped = "The post is live, but the story couldn't be added.";
    else if (made?.id) story = { id: made.id as string, audience: storyAudience };
  }
  await bustHomeFeedCache(author).catch(() => null);
  tellFriends(author, postId, (post.title as string) || null, story);
  return storySkipped ? { storySkipped } : {};
}

/**
 * The friends-activity push and email for a post made in Create Post (owner, 2026-11-27: "the friends activities push
 * is not working"). The old publish path (lib/social/posts.ts) has always run `notifyNewPost`; this one — every post
 * since the new composer (2026-11-06) — never did, so nobody heard about them. Runs when the post goes LIVE (here:
 * now, or when its scheduled time comes), and `notifyNewPost` itself refuses anything not published and visible.
 * "Also share to your story" tells them about the story too, as /api/stories does.
 *
 * after(), not a bare void: a serverless function may freeze the moment the response is sent, cutting a fan-out off
 * half way. Outside a request (the scheduler's script path) it simply runs now. Imported lazily, like posts.ts, so the
 * push stack is parsed only when a post is actually published.
 */
function tellFriends(author: string, postId: string, caption: string | null, story: { id: string; audience: "everyone" | "close_friends" } | null): void {
  const fanOut = () =>
    import("@/lib/social/creator-notify-emit")
      .then(async (m) => {
        await m.notifyNewPost(author, postId, caption);
        if (story) await m.notifyNewStory(author, story.id, story.audience);
      })
      .catch(() => {});
  try {
    after(fanOut);
  } catch {
    void fanOut();
  }
}
