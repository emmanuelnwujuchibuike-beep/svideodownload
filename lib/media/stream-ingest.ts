import "server-only";

import { DEFAULT_CAPTION_LANGUAGES, copyToStreamDetailed, generateStreamCaptionsMulti, hasStream } from "@/lib/media/stream";
import { soundMixPending } from "@/lib/social/sound-mix";
import { createAdminClient } from "@/lib/supabase/admin";

export type StreamIngestResult =
  | { ok: true; uid: string }
  | { ok: false; skipped: "not-found" | "not-video" | "sound-mix-pending" | "stream-disabled" | "no-pullable-url" }
  | { ok: false; error: string };

/**
 * Every published video plays through Cloudflare Stream (owner, 2026-10-31: "use streaming for the publish, feed and
 * reels, AI reels" — and "also from the Download that says publish to everyone").
 *
 * Until now only the story studio asked for this (POST /api/posts/[id]/stream-ingest) and the Download publish's store
 * step did it on its own; a reel or post uploaded from the composer never reached Stream, so every one of them played
 * its original file — a 26 Mbps phone original is ~13 MB before its first 4 seconds can play. Stream serves the same
 * clip as adaptive HLS from the edge: the first frames arrive in small segments, at the top rendition the connection
 * can carry (lib/media/hls.ts starts there and is not capped to the player's size).
 *
 * ONE place for it: the stream-ingest route, the Reels and post publishes, and the admin backfill all call this. The
 * original R2 file stays — it is the download, the archive and the fallback. Best-effort: it never fails a publish.
 */
export async function ingestPostToStream(postId: string): Promise<StreamIngestResult> {
  const db = createAdminClient();
  const { data: post } = await db
    .from("posts")
    .select("publisher_id, media_kind, media_url, source_url, platform, stream_uid")
    .eq("id", postId)
    .maybeSingle();
  if (!post) return { ok: false, skipped: "not-found" };
  if (post.media_kind !== "video") return { ok: false, skipped: "not-video" };
  if (post.stream_uid) return { ok: true, uid: post.stream_uid as string };
  // 0308: a reel waiting for its "Use this sound" audio would be copied with its OLD audio — the worker swaps the file
  // first (server/services/sound-mix-service.ts) and the reel then plays that MP4
  if (await soundMixPending(postId)) return { ok: false, skipped: "sound-mix-pending" };
  if (!hasStream) return { ok: false, skipped: "stream-disabled" };

  // A public URL Cloudflare can fetch: the stored MP4, or (our own uploads) the R2 source URL. External platform URLs
  // aren't reliably pullable — a Download publish reaches Stream from its store step instead.
  const url = (post.media_url as string | null) || (post.platform === "frenz" ? (post.source_url as string | null) : null);
  if (!url) return { ok: false, skipped: "no-pullable-url" };

  const copied = await copyToStreamDetailed(url, post.publisher_id as string);
  if (!copied.uid) return { ok: false, error: copied.error ?? "Stream ingest failed." };
  const uid = copied.uid;

  try {
    await db.from("posts").update({ stream_uid: uid }).eq("id", postId);
  } catch {
    /* column exists (migration 0016) — but stay resilient */
  }
  // Captions (accessibility) — queued by Cloudflare, rendered through HLS. Fire-and-forget; the Stream webhook asks
  // again for any language that didn't take once the video is ready.
  void generateStreamCaptionsMulti(uid, DEFAULT_CAPTION_LANGUAGES)
    .then((langs) => {
      if (langs.length) return db.from("posts").update({ caption_languages: langs }).eq("id", postId);
    })
    .catch(() => {});
  return { ok: true, uid };
}
