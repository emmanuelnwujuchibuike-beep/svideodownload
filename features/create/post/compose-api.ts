"use client";

import type { DraftFields, Edits, MediaKind } from "@/lib/compose/rules";
import { getClient } from "@/lib/supabase/client-lazy";

/**
 * Create Post's ONE client for the server (owner brief 2026-11-06 §5.7): every call the page makes goes through here, typed.
 * The routes are app/api/compose/*; the four searches are Postgres functions the signed-in member may call directly
 * (migration 0326), which keeps typing-speed autocomplete off our servers.
 */

export interface DraftMedia {
  id: string;
  position: number;
  kind: MediaKind;
  mime: string | null;
  size_bytes: number | null;
  width: number | null;
  height: number | null;
  duration_ms: number | null;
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
export type UploadPlan =
  | { mode: "single"; uploadUrl: string; publicUrl: string }
  | { mode: "multipart"; uploadId: string; partBytes: number; parts: number; publicUrl: string };

export class ComposeApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ComposeApiError";
  }
}

async function call<T>(path: string, method: "GET" | "POST" | "PATCH" | "DELETE", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/compose/${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ComposeApiError("network", 0, "You appear to be offline. Your post is saved on this phone.");
  }
  const json = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  if (!res.ok) throw new ComposeApiError(json?.error ?? "server", res.status, json?.message ?? "Something went wrong. Try again.");
  return json as T;
}

export const composeApi = {
  latestDraft: () => call<{ draft: Draft | null }>("draft", "GET").then((r) => r.draft),
  openDraft: (clientDraftId: string) => call<{ draft: Draft }>("draft", "POST", { clientDraftId }).then((r) => r.draft),
  saveFields: (draftId: string, fields: DraftFields) => call<{ ok: true; updatedAt: string }>("draft", "PATCH", { draftId, fields }),
  discard: (draftId: string) => call<{ ok: true }>(`draft?id=${encodeURIComponent(draftId)}`, "DELETE"),

  register: (draftId: string, m: { kind: MediaKind; mime: string; sizeBytes: number; width?: number | null; height?: number | null; durationMs?: number | null }) =>
    call<{ media: DraftMedia; upload: UploadPlan }>("media", "POST", { draftId, ...m }),
  partLinks: (mediaId: string, parts?: number[]) => call<{ done: number[]; links: { n: number; url: string }[] }>("media/parts", "POST", { mediaId, parts }),
  freshPutLink: (mediaId: string) => call<{ uploadUrl: string }>("media/parts", "POST", { mediaId, single: true }).then((r) => r.uploadUrl),
  complete: (mediaId: string, thumbnailUrl?: string | null) => call<{ media: DraftMedia }>("media/complete", "POST", { mediaId, thumbnailUrl }).then((r) => r.media),
  updateMedia: (mediaId: string, patch: { edits?: Edits; altText?: string | null; peopleTags?: DraftMedia["people_tags"]; coverUrl?: string | null; thumbnailUrl?: string | null }) =>
    call<{ media: DraftMedia }>("media", "PATCH", { mediaId, ...patch }).then((r) => r.media),
  removeMedia: (mediaId: string) => call<{ ok: true }>(`media?id=${encodeURIComponent(mediaId)}`, "DELETE"),
  reorder: (draftId: string, order: string[]) => call<{ ok: true }>("reorder", "POST", { draftId, order }),
  publish: (draftId: string) => call<{ postId: string; status: "published" | "scheduled" | "processing"; already?: boolean; storySkipped?: string }>("publish", "POST", { draftId }),

  captions: (draftId: string, seed: number) => call<{ captions: { text: string; style: "playful" | "story" | "question" }[] }>("captions", "POST", { draftId, seed }).then((r) => r.captions),
  locations: (q: string) => call<{ configured: boolean; results: { id: string; name: string; address: string | null }[] }>(`locations?q=${encodeURIComponent(q)}`, "GET"),
  gifs: (q: string) => call<{ configured: boolean; results: { id: string; title: string; preview: string; width: number | null; height: number | null }[] }>(`gifs?q=${encodeURIComponent(q)}`, "GET"),
  addGif: (draftId: string, gifId: string) => call<{ media: DraftMedia }>("gifs", "POST", { draftId, gifId }).then((r) => r.media),
  albums: () => call<{ albums: { id: string; name: string }[] }>("albums", "GET").then((r) => r.albums),
  createAlbum: (name: string) => call<{ album: { id: string; name: string } }>("albums", "POST", { name }).then((r) => r.album),
};

/* ───────────────────────── searches (Postgres functions, migration 0326) ───────────────────────── */

export interface PersonHit {
  id: string;
  handle: string;
  display_name: string | null;
  avatar_url: string | null;
  is_verified: boolean;
  followed: boolean;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  try {
    const sb = await getClient();
    const { data, error } = await sb.rpc(fn, args);
    return error ? null : (data as T);
  } catch {
    return null;
  }
}

export const searchPeople = (q: string) => rpc<PersonHit[]>("search_users_for_mention", { q, p_limit: 8 }).then((r) => r ?? []);
export const searchTags = (q: string) => rpc<{ tag: string; post_count: number }[]>("search_hashtags", { q, p_limit: 8 }).then((r) => r ?? []);
export const closeFriendsCount = () => rpc<number>("get_close_friends_count", {});
export const bestPostTimes = (tz: string) => rpc<{ hour: number; minute: number; score: number }[]>("get_best_post_times", { tz }).then((r) => r ?? []);
