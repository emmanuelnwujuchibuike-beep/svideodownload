import { createHash } from "node:crypto";

import { after, NextResponse } from "next/server";
import { z } from "zod";

import { cacheDelete, getCached } from "@/lib/cache";
import { CAPTION_MAX_CHARS, normalizeCaption } from "@/lib/social/caption";
import { notifyNewStory } from "@/lib/social/creator-notify-emit";
import { parseAudience, readStorySettings } from "@/lib/social/story-settings";
import { bustHomeFeedCache } from "@/lib/social/home-feed";
import { ensureOriginalSound } from "@/lib/social/original-sound";
import { markSoundMix } from "@/lib/social/sound-mix";
import { kickSoundMix } from "@/lib/social/sound-mix-kick";
import { getActiveStories, type StoryScope } from "@/lib/social/stories";
import { checkStoryVideo } from "@/lib/social/story-media";
import { isOwnUpload, storageBasesFromEnv } from "@/lib/storage/owned-media";
import { releaseUnreferencedUploads } from "@/lib/storage/release-unreferenced";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/stories?scope=all|friends|following|creators — active stories grouped by author (creators: people you follow who don't follow you back). */
export async function GET(request: Request) {
  let viewerId: string | null = null;
  try {
    viewerId = (await getRequestSupabase(request)).user?.id ?? null;
  } catch {
    /* anon */
  }
  const raw = new URL(request.url).searchParams.get("scope");
  const scope: StoryScope = raw === "friends" || raw === "following" || raw === "creators" ? raw : "all";

  // Cached 20s per (viewer, scope). Measured 2026-07-16: getActiveStories costs
  // ~850-1200ms for a ~1.3KB payload — it's round-trip-bound (several sequential
  // queries), not data-bound, so caching the result is the whole win. The client
  // paints from its own disk cache regardless, so this is about how fast the
  // background revalidation settles, and about not paying a second of DB time on
  // every entrance to /home and /messages.
  //
  // Per-VIEWER key, always: story visibility is per-viewer (scoped audiences,
  // blocks, restrictions, and hidden accounts since 0082). A shared key here
  // would serve one person's rings to another.
  //
  // 20s, not longer: a story you just posted must show up on your next look.
  // bustStoryCache() below clears the poster's own key immediately on publish.
  // Stories Part 2 (2026-10-26): 50 rings for Home/Messages (everyone the viewer is tied to first, then public
  // discovery), 100 for a Friends tab — 24 cut off people the viewer knows once enough of them had a story up.
  const groups = await getCached(`stories:${viewerId ?? "anon"}:${scope}`, 20, () =>
    getActiveStories(viewerId, scope === "all" ? 50 : 100, scope),
  );
  return NextResponse.json({ groups }, { headers: { "Cache-Control": "private, no-store" } });
}

// A refused story upload's files go only when nothing references them: lib/storage/release-unreferenced.ts (shared with highlights).

const mediaItem = z.object({
  url: z.string().url().max(2048),
  kind: z.enum(["image", "video"]),
  thumbnailUrl: z.string().url().max(2048).nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
});

const schema = z.object({
  mediaUrl: z.string().url().max(2048),
  mediaKind: z.enum(["image", "video"]),
  // 250 words, backed by a character ceiling — see lib/social/caption.ts for
  // why a word limit needs both. Was a flat 300 characters (~50 words).
  caption: z.string().trim().max(CAPTION_MAX_CHARS).optional(),
  /** Cover image captured from the first frame of a video upload. */
  thumbnailUrl: z.string().url().max(2048).optional(),
  /**
   * Natural pixel size of the cover media, captured client-side
   * (`readImageSize`/`captureVideoPoster`). Owner, 2026-08-17: native
   * uploads never carried this to the `posts` row at all (only album items
   * in `post_media`, below, ever got it) — every native post fell back to
   * the feed's generic aspect-ratio guess, the same "wrong size... whenever
   * i enter" glitch the downloader/repost pipeline had for the same reason.
   */
  mediaWidth: z.number().int().positive().nullable().optional(),
  mediaHeight: z.number().int().positive().nullable().optional(),
  /** Where the upload goes: the Feed, the Reels product, a 24h story, or feed+story.
      Feed and Reels are separate — nothing appears in both unless published twice. */
  destination: z.enum(["post", "reel", "story", "both"]).optional(),
  /**
   * Carousel/album: the full ORDERED media list (item 0 = the cover; mediaUrl/
   * mediaKind must match it). Destination rule: ANY album — photos, multiple
   * videos, or a mix — is Feed-only. Reels never carries more than one video.
   */
  media: z.array(mediaItem).min(2).max(20).optional(),
  // Legacy flag from the old story-only composer.
  shareReel: z.boolean().optional(),
  /** Feature 15 Part 7: the sound picked in the Reel composer, if any — attached
   *  after the post exists so a bad/foreign id can never block publishing. */
  soundId: z.string().uuid().optional(),
  /** 0314: with a sound, keep the video's own audio under it (mixed) — default false: the sound replaces it */
  keepOriginalAudio: z.boolean().optional(),
  /** 0313: who this story reaches — omitted = the member's saved default (Settings → Stories). */
  audience: z.enum(["everyone", "close_friends"]).optional(),
  /** Mature (posts.is_nsfw): the post is covered for anyone who hasn't turned mature posts on. A story has no cover,
   *  so a mature upload never goes to stories. Sexual content is never allowed. */
  mature: z.boolean().optional(),
});

/**
 * POST /api/stories — create content from an upload. Depending on `destination`
 * it publishes a public post (photo or video) on the user's profile/feed, a 24h
 * story, or both. Kept here (not /api/posts) because it shares the upload path.
 */
export async function POST(request: Request) {
  // the website's cookie or the app's Bearer sign-in
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid upload." }, { status: 400 });
  const { mediaUrl, mediaKind, caption, thumbnailUrl, mediaWidth, mediaHeight, soundId, keepOriginalAudio } = parsed.data;
  // Every post carries a cover: the image itself, or the captured video frame.
  const cover = mediaKind === "image" ? mediaUrl : (thumbnailUrl ?? null);
  const destination = parsed.data.destination ?? (parsed.data.shareReel ? "both" : "post");
  const mature = parsed.data.mature === true;
  // a story has no cover for mature content: a mature story-only upload is refused, "post + story" posts only
  if (mature && destination === "story") {
    return NextResponse.json({ error: "Mature content can't go to your story. Post it to your feed instead." }, { status: 400 });
  }
  const wantStory = !mature && (destination === "story" || destination === "both");
  const wantPost = destination === "post" || destination === "both" || destination === "reel";
  // Explicit product choice: a Reel lives ONLY in Reels; a post lives ONLY in the feed.
  // Album rule: ANY album — mixed photos+videos, or multiple videos — can
  // never be a Reel (Reels never carries more than one video) — it publishes
  // to the feed regardless of what the client asked for. Enforced here too,
  // not just in the upload UI, since a request can always be replayed/edited.
  const media = parsed.data.media;
  const isAlbum = !!media && media.length > 1;
  const format = destination === "reel" && !isAlbum ? "reel" : "feed";

  let storyId: string | null = null;
  /** Why the story half of a "post + story" publish was skipped — the post still goes out (owner, 2026-11-01). */
  let storySkipped: string | null = mature && destination === "both" ? "Mature posts don't go to stories, so only the post went up." : null;
  if (wantStory) {
    /*
      🔴 Stories Part 1 (2026-10-26, audit S3). A story's media must be THIS
      member's own upload of the kind it claims to be — never another member's
      file, and never an address on another site (a tracking image there would
      learn every viewer's IP). The cover likewise. Read from the URL's own key
      (lib/storage/owned-media.ts), so it costs no lookup.
    */
    const bases = storageBasesFromEnv();
    if (!isOwnUpload(mediaUrl, user.id, mediaKind, bases)) {
      return NextResponse.json({ error: "That file can't be used for a story. Upload it again." }, { status: 400 });
    }
    if (mediaKind === "video" && thumbnailUrl && !isOwnUpload(thumbnailUrl, user.id, "image", bases)) {
      return NextResponse.json({ error: "That cover can't be used for a story. Upload it again." }, { status: 400 });
    }
    // A suspended account publishes nothing (lib/social/account-visibility.ts `canAccountPublish`).
    const { data: author } = await createAdminClient().from("profiles").select("is_suspended").eq("id", user.id).maybeSingle();
    if (author?.is_suspended) return NextResponse.json({ error: "Your account can't post right now." }, { status: 403 });

    /*
      🔴 Stories Part 4 (2026-10-26, audit B7): a story video is checked from the FILE — its length (≤ 60 s) and a
      codec every phone plays (H.264) — read from its own index with range requests (lib/social/story-media.ts),
      never from anything the browser says. Refused before any row exists; a story-only upload that nothing else
      uses is then deleted, so a refusal leaves no orphan file behind. Feed posts and reels keep their own rules.
    */
    let storyRefused = false;
    if (mediaKind === "video") {
      const verdict = await checkStoryVideo(mediaUrl);
      if (!verdict.ok) {
        if (!wantPost) {
          await releaseUnreferencedUploads([mediaUrl, thumbnailUrl ?? null], bases);
          return NextResponse.json({ error: verdict.message, reason: verdict.reason }, { status: 400 });
        }
        // "Also share to your story": the story is skipped, never the post (owner, 2026-11-01 — videos must post)
        storySkipped = verdict.message;
        storyRefused = true;
      }
    }
    if (!storyRefused) {
      // `thumbnail_url` (0083) is what stops the story ring streaming this MP4 on
      // every mount just to paint a 68px circle. The client already captures and
      // uploads this poster and has always sent it — it was being dropped here for
      // want of a column.
      //
      // Written by the SERVER: since 0285 a member session cannot insert a story at
      // all, and the database stamps every story with its own 24 hour life.
      // 0313: the member's story settings fill what the composer did not say — audience, resharing, replies
      const prefs = await readStorySettings(createAdminClient(), user.id);
      const audience = parseAudience(parsed.data.audience) ?? prefs.defaultAudience;
      const base = {
        user_id: user.id,
        media_url: mediaUrl,
        media_kind: mediaKind,
        caption: caption ?? null,
        thumbnail_url: mediaKind === "video" ? (thumbnailUrl ?? null) : null,
      };
      let { data: story, error } = await createAdminClient()
        .from("stories")
        .insert({ ...base, audience, allow_reshare: prefs.allowReshare, allow_replies: prefs.replies !== "off" })
        .select("id")
        .single();
      // 0313 not applied: a close-friends story must NOT go out to everyone — refuse it; an everyone story posts as before
      if (error && /audience|42703|does not exist|schema cache/.test(error.message ?? "")) {
        if (audience === "close_friends") return NextResponse.json({ error: "Close friends stories aren't available yet." }, { status: 503 });
        ({ data: story, error } = await createAdminClient().from("stories").insert(base).select("id").single());
      }
      if (!story) return NextResponse.json({ error: "Couldn't post story." }, { status: 500 });
      if (error) return NextResponse.json({ error: "Couldn't post story." }, { status: 500 });
      storyId = story.id as string;

      /* Notify anyone who explicitly asked to hear about this person's stories
         (owner, 2026-08-23). Opt-in only, so this is a no-op unless someone
         deliberately turned it on. Fire-and-forget — a story must never fail to
         post because a notification could not be delivered. */
      // after(): the fan-out finishes even though the response has gone (a bare void could be frozen mid-way)
      const sid = storyId;
      after(() => notifyNewStory(user.id, sid, audience).catch(() => {}));
    }
  }

  // Publish a public post backed by the upload (photo or video).
  let postId: string | null = null;
  if (wantPost) {
    const admin = createAdminClient();
    const { data: prof } = await admin.from("profiles").select("handle, is_suspended").eq("id", user.id).maybeSingle();
    if (prof?.handle && !prof.is_suspended) {
      const hash = createHash("sha256").update(mediaUrl).digest("hex");
      const base = {
        publisher_id: user.id,
        source_url: mediaUrl,
        source_url_hash: hash,
        platform: "frenz",
        media_kind: mediaKind,
        // No caption → store an empty title (the feed/reel simply shows no
        // caption). Never invent an automatic "My video"/"My photo".
        //
        // `normalizeCaption` rather than a bare slice: the composer's limit is
        // a courtesy to whoever is typing, not a boundary — this endpoint is
        // also called by the app's own retry paths. It enforces the word cap
        // and normalises CRLF/blank-line runs so a caption cannot render as a
        // page of empty space under `whitespace-pre-line`.
        title: normalizeCaption(caption ?? ""),
        media_url: mediaUrl,
        thumbnail_url: cover,
        // Falls back to the album's own item-0 dimensions when the top-level
        // field is absent — a client that only sent per-item `media[]` sizes
        // (the older album path) still gets its cover post sized correctly.
        media_width: mediaWidth ?? media?.[0]?.width ?? null,
        media_height: mediaHeight ?? media?.[0]?.height ?? null,
        visibility: "public",
        status: "published",
        is_nsfw: mature,
      };
      // `format` column arrives with migration 0031 — plain insert until then.
      const first = await admin.from("posts").insert({ ...base, format }).select("id").maybeSingle();
      let post = first.data;
      if (first.error?.code === "42703") {
        ({ data: post } = await admin.from("posts").insert(base).select("id").maybeSingle());
      }
      postId = (post?.id as string) ?? null;

      // Album items (carousel / reel album) — ordered rows in post_media
      // (migration 0032; silently skipped until it's applied). The post's own
      // media stays item 0, so nothing breaks for single-media readers.
      if (postId && media && media.length > 1) {
        await admin
          .from("post_media")
          .insert(
            media.map((m, idx) => ({
              post_id: postId,
              idx,
              media_kind: m.kind,
              media_url: m.url,
              thumbnail_url: m.thumbnailUrl ?? null,
              media_width: m.width ?? null,
              media_height: m.height ?? null,
            })),
          )
          .then(
            (r) => r,
            () => null,
          );
      }

      // Attaches AFTER the post exists — a sound id that's since gone private,
      // deleted, or was never real just leaves the post with none rather than
      // failing the whole publish over a picker that's incidental to it.
      if (postId && soundId) {
        await admin.from("posts").update({ sound_id: soundId }).eq("id", postId).then(
          (r) => r,
          () => null,
        );
        // 0314, its own write: before the column exists this fails alone, never costing the post its sound
        if (keepOriginalAudio) {
          await admin.from("posts").update({ sound_keep_original: true }).eq("id", postId).then(
            (r) => r,
            () => null,
          );
        }
        // 0308: a reel made with "Use this sound" PLAYS that sound — the worker replaces the video's own audio with it
        // (owner, 2026-10-30), after the response; until then the reel plays as uploaded
        if (format === "reel" && mediaKind === "video") {
          const id = postId;
          after(async () => {
            if (await markSoundMix(id, soundId)) kickSoundMix();
          });
        }
      } else if (postId && format === "reel" && mediaKind === "video") {
        // 0308: every reel's own audio is a sound others can reuse — "Original sound · @handle" (lib/social/original-sound.ts)
        const id = postId;
        after(() => ensureOriginalSound(id).then(() => undefined));
      }
    } else if (!wantStory) {
      return NextResponse.json({ error: "Finish setting up your profile to post." }, { status: 403 });
    }
  }

  // The publisher's own feed caches are busted so the new post/reel shows up
  // the moment their feed re-renders — never "where did my upload go?".
  if (postId) await bustHomeFeedCache(user.id);
  // Same promise for the story ring: the 20s GET cache above must never be the
  // reason you can't see the story you just posted. Only the poster's own keys
  // need clearing — everyone else's entries are ≤20s stale by construction.
  if (storyId) {
    await Promise.all(
      (["all", "friends", "following", "creators"] as const).map((s) => cacheDelete(`stories:${user.id}:${s}`)),
    ).catch(() => {});
  }

  return NextResponse.json({ ok: true, storyId, postId, ...(storySkipped ? { storySkipped } : {}) });
}
