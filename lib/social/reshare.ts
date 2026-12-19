import { createHash } from "node:crypto";

import { publishNotification } from "@/lib/notifications/publish";
import { bustHomeFeedCache } from "@/lib/social/home-feed";
import { sendMessage } from "@/lib/social/messages";
import {
  canReshareTo,
  isValidReelMedia,
  type ReshareDestination,
  type ReshareSource,
} from "@/lib/social/reshare-rules";
import { readStorySettings } from "@/lib/social/story-settings";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Resharing — lifting media out of where it was published into somewhere else,
 * and the original author's control over whether that's allowed at all.
 *
 * Owner spec (2026-07-16), implemented literally:
 *   - media SENT TO YOU IN CHAT may be reshared to a story, the feed, or Reels;
 *   - a FRIEND'S STORY may be reshared "to their own stories or private chat
 *     no where else";
 *   - "users who made the posts on stories or who sent the media in chat can
 *     set the media to be reshare or not".
 *
 * The destination rules are a single table (`ALLOWED_DESTINATIONS`) rather than
 * scattered `if`s, because "nowhere else" is the whole point of the second rule
 * — a story must never reach the feed or Reels, and that's much easier to read,
 * test and keep true as one map than as branches across two call sites.
 *
 * Everything here is enforced SERVER-side. `allow_reshare` is an honest social
 * signal, not a security boundary (a chat recipient can already screenshot a
 * photo they can see) — but it must still be impossible to bypass with a
 * hand-rolled request, so the check lives here rather than in the UI.
 */

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

// The rules themselves live in `reshare-rules.ts` — pure, importable from a
// client component without dragging this module's server dependencies
// (node:crypto, the admin client, sendMessage) into the browser bundle.
export {
  ALLOWED_DESTINATIONS,
  RESHARE_DESTINATIONS,
  canReshareTo,
  isValidReelMedia,
  type ReshareDestination,
  type ReshareSource,
} from "@/lib/social/reshare-rules";

export type ReshareResult =
  | { ok: true; postId?: string | null; storyId?: string | null }
  | { ok: false; reason: "not-found" | "forbidden" | "not-allowed" | "bad-destination" | "failed" };

interface SourceMedia {
  mediaUrl: string;
  mediaKind: "image" | "video";
  thumbnailUrl: string | null;
  /** The person who published the source — never the viewer resharing it. */
  authorId: string;
  /** A post marked mature (posts.is_nsfw): only ever reshared as a post or reel, which keep the mark and its cover. */
  mature?: boolean;
}

/**
 * Resolve the media behind a chat attachment the viewer is allowed to reshare.
 * Fails closed on every step: the message must exist, the viewer must be a
 * member of its conversation, and the sender must not have turned resharing
 * off.
 */
async function resolveMessageMedia(viewerId: string, messageId: string, attachmentId: string): Promise<SourceMedia | { error: ReshareResult }> {
  const db = createAdminClient();

  const { data: msg } = await db
    .from("messages")
    .select("id, conversation_id, sender_id, allow_reshare, deleted_at")
    .eq("id", messageId)
    .maybeSingle();
  if (!msg || msg.deleted_at) return { error: { ok: false, reason: "not-found" } };

  // Membership, not authorship: the whole point is that a RECIPIENT reshares.
  const { data: member } = await db
    .from("conversation_members")
    .select("user_id")
    .eq("conversation_id", msg.conversation_id as string)
    .eq("user_id", viewerId)
    .maybeSingle();
  if (!member) return { error: { ok: false, reason: "forbidden" } };

  // The sender's own message is always resharable BY THE SENDER — the toggle is
  // there to stop OTHER people lifting it out, not to lock the author out of
  // their own media.
  const isSender = (msg.sender_id as string) === viewerId;
  // `allow_reshare` arrives with migration 0081; treat a missing column as
  // "allowed" so an unapplied migration degrades to today's behaviour rather
  // than blocking the feature outright.
  const allowed = msg.allow_reshare === undefined || msg.allow_reshare === null ? true : !!msg.allow_reshare;
  if (!isSender && !allowed) return { error: { ok: false, reason: "not-allowed" } };

  const { data: att } = await db
    .from("message_attachments")
    .select("id, media_kind, media_url, thumbnail_url")
    .eq("id", attachmentId)
    .eq("message_id", messageId)
    .maybeSingle();
  if (!att) return { error: { ok: false, reason: "not-found" } };

  const kind = att.media_kind as string;
  if (kind !== "image" && kind !== "video") return { error: { ok: false, reason: "bad-destination" } };

  return {
    mediaUrl: att.media_url as string,
    mediaKind: kind,
    thumbnailUrl: (att.thumbnail_url as string | null) ?? null,
    authorId: msg.sender_id as string,
  };
}

/**
 * Resolve a story the viewer may reshare. A story is visible to the viewer if
 * it hasn't expired; `allow_reshare` is the author's own switch.
 */
async function resolveStoryMedia(viewerId: string, storyId: string): Promise<SourceMedia | { error: ReshareResult }> {
  const db = createAdminClient();
  // 0313's audience rides along; an unapplied 0313 answers without it (every story is then "everyone")
  const first = await db
    .from("stories")
    .select("id, user_id, media_url, media_kind, allow_reshare, expires_at, audience")
    .eq("id", storyId)
    .maybeSingle();
  const story = first.error
    ? (await db.from("stories").select("id, user_id, media_url, media_kind, allow_reshare, expires_at").eq("id", storyId).maybeSingle()).data
    : first.data;
  if (!story) return { error: { ok: false, reason: "not-found" } };
  if (new Date(story.expires_at as string).getTime() <= Date.now()) {
    return { error: { ok: false, reason: "not-found" } };
  }

  const isAuthor = (story.user_id as string) === viewerId;
  const allowed = story.allow_reshare === undefined || story.allow_reshare === null ? true : !!story.allow_reshare;
  if (!isAuthor && !allowed) return { error: { ok: false, reason: "not-allowed" } };
  // 0313: a close-friends story was shared with a hand-picked few — nobody else may pass it on
  if (!isAuthor && (story as { audience?: string | null }).audience === "close_friends") return { error: { ok: false, reason: "not-allowed" } };
  /*
    🔴 Stories Part 1 (2026-10-26, audit S4): only a story the viewer may SEE can
    be reshared — the rings' own rules (`story_view_access`, 0285: blocks and
    status restrictions both ways, a suspended or hidden author, a private
    profile without a direct chat). Before this a blocked member could reshare
    by id. The provenance written below comes from THIS row, never the request.
  */
  if (!isAuthor) {
    const { data: access, error } = await db.rpc("story_view_access", { p_story: storyId, p_viewer: viewerId });
    if (error || access !== "ok") return { error: { ok: false, reason: access === "expired" || access === "missing" ? "not-found" : "forbidden" } };
  }

  const kind = (story.media_kind as string) === "video" ? "video" : "image";
  return {
    mediaUrl: story.media_url as string,
    mediaKind: kind,
    thumbnailUrl: null,
    authorId: story.user_id as string,
  };
}

/**
 * Resolve a feed post or reel the viewer may put on their story (owner, 2026-10-14). The same
 * audience the post already has decides it, never wider: a public post, a followers-only post
 * when the viewer follows its author, or the viewer's own post. Drafts, removed posts and a
 * block in either direction fail closed. An album shares the item the viewer was on
 * (`mediaIndex`, from post_media), else its cover media.
 */
async function resolvePostMedia(viewerId: string, postId: string, mediaIndex?: number): Promise<SourceMedia | { error: ReshareResult }> {
  const db = createAdminClient();
  const { data: post } = await db
    .from("posts")
    .select("id, publisher_id, status, visibility, media_kind, media_url, thumbnail_url, is_nsfw")
    .eq("id", postId)
    .maybeSingle();
  if (!post || post.status !== "published") return { error: { ok: false, reason: "not-found" } };
  const authorId = post.publisher_id as string;
  if (authorId !== viewerId) {
    if (post.visibility === "private") return { error: { ok: false, reason: "forbidden" } };
    const { data: block } = await db
      .from("blocks")
      .select("blocker_id")
      .or(`and(blocker_id.eq.${viewerId},blocked_id.eq.${authorId}),and(blocker_id.eq.${authorId},blocked_id.eq.${viewerId})`)
      .limit(1);
    if ((block ?? []).length > 0) return { error: { ok: false, reason: "forbidden" } };
    if (post.visibility === "followers") {
      const { data: follow } = await db.from("follows").select("follower_id").eq("follower_id", viewerId).eq("following_id", authorId).maybeSingle();
      if (!follow) return { error: { ok: false, reason: "forbidden" } };
    }
  }
  let media = { url: post.media_url as string | null, kind: post.media_kind as string | null, thumb: post.thumbnail_url as string | null };
  if (mediaIndex !== undefined && mediaIndex > 0) {
    // by POSITION in idx order, which is how the feed numbers an album (home-feed.ts), not by the raw idx value
    const { data: rows } = await db.from("post_media").select("media_kind, media_url, thumbnail_url").eq("post_id", postId).order("idx", { ascending: true }).range(mediaIndex, mediaIndex);
    const item = (rows ?? [])[0] as { media_kind: string; media_url: string; thumbnail_url: string | null } | undefined;
    if (item) media = { url: item.media_url as string, kind: item.media_kind as string, thumb: (item.thumbnail_url as string | null) ?? null };
  }
  if (!media.url) return { error: { ok: false, reason: "not-found" } };
  return { mediaUrl: media.url, mediaKind: media.kind === "video" ? "video" : "image", thumbnailUrl: media.thumb, authorId, mature: post.is_nsfw === true };
}

export interface ReshareInput {
  viewerId: string;
  source: ReshareSource;
  /** Message id (source="message") or story id (source="story"). */
  sourceId: string;
  /** Which attachment of the message — required for source="message". */
  attachmentId?: string;
  destination: ReshareDestination;
  caption?: string;
  /** Required for destination="chat". */
  conversationId?: string;
  /** source="post": which item of an album (0 = the post's own media). */
  mediaIndex?: number;
}

/**
 * Perform a reshare. Reuses the source's existing storage URL rather than
 * re-uploading the bytes — it's already our own object, so a copy would double
 * storage and egress (see the egress-cloudflare-storage notes) for no benefit.
 */
/**
 * Tell the original author their media was reshared (owner, 2026-07-16).
 *
 * ONE call handles both halves of the owner's rule — "send push notification if
 * they are not in the app and when they are in the app, dont send a push
 * notification rather send a premium drop down notification":
 *   - the `notifications` row makes the in-app drop-down appear (the live toast
 *     is driven by a realtime insert on that table);
 *   - the push is dispatched, and the SERVICE WORKER decides whether to display
 *     it — it suppresses the system notification when any window is visible
 *     (see public/sw/push.js). That decision has to live there: the server has
 *     no reliable "is the app open right now" signal, and guessing wrong means
 *     silently dropping a real notification.
 *
 * Never notifies you about your own reshare, and never blocks the reshare
 * itself — a failed notification must not fail the action the user took.
 */
async function notifyAuthorOfReshare(opts: {
  authorId: string;
  viewerId: string;
  destination: ReshareDestination;
  /** What was reshared, so the sentence can name it. */
  source?: ReshareInput["source"];
  postId?: string | null;
}): Promise<void> {
  if (opts.authorId === opts.viewerId) return;
  try {
    const db = createAdminClient();
    const { data: actor } = await db.from("profiles").select("display_name, handle").eq("id", opts.viewerId).maybeSingle();
    const name = (actor?.display_name as string) || (actor?.handle ? `@${actor.handle as string}` : "Someone");
    const where =
      opts.destination === "story" ? "their story" : opts.destination === "reel" ? "Reels" : opts.destination === "chat" ? "a chat" : "their feed";
    /*
      🔴 The NAME is in the title (owner, 2026-10-04: "users should receive push
      notification when a user reshared their story and the user name that
      reshared it").

      It already named them in the body — and a lock-screen notification is very
      often read as its title alone, with the body truncated or collapsed behind
      a stack. "Your media was reshared" told the author the one thing they
      already knew and withheld the one thing they wanted.

      `what` says "story" for a story so the sentence matches what was actually
      taken, rather than the vaguer "media" that covered both cases badly.
      `genericBody` is unchanged and still carries no name — that is the
      hide-push-preview path, and naming somebody there would defeat it.
    */
    const what = opts.source === "story" ? "story" : opts.source === "post" ? "post" : "media";
    await publishNotification({
      userId: opts.authorId,
      type: "reshare",
      actorId: opts.viewerId,
      postId: opts.postId ?? null,
      push: {
        title: `${name} reshared your ${what}`,
        body: `Reshared to ${where}.`,
        genericBody: "Someone reshared your media.",
        url: opts.postId ? `/p/${opts.postId}` : "/notifications",
      },
    });
  } catch {
    /* best-effort — never fail the reshare over a notification */
  }
}

export async function reshare(input: ReshareInput): Promise<ReshareResult> {
  if (!hasSupabase) return { ok: false, reason: "failed" };
  const { viewerId, source, sourceId, destination, caption } = input;

  if (!canReshareTo(source, destination)) return { ok: false, reason: "bad-destination" };

  const resolved =
    source === "message"
      ? input.attachmentId
        ? await resolveMessageMedia(viewerId, sourceId, input.attachmentId)
        : ({ error: { ok: false as const, reason: "not-found" as const } } as const)
      : source === "post"
        ? await resolvePostMedia(viewerId, sourceId, input.mediaIndex)
        : await resolveStoryMedia(viewerId, sourceId);
  if ("error" in resolved) return resolved.error;

  if (destination === "reel" && !isValidReelMedia(resolved.mediaKind)) {
    return { ok: false, reason: "bad-destination" };
  }

  // a story and a chat have no cover for mature content: a mature post is reshared as a post or reel only
  if (resolved.mature && (destination === "story" || destination === "chat")) return { ok: false, reason: "not-allowed" };

  const db = createAdminClient();

  if (destination === "chat") {
    if (!input.conversationId) return { ok: false, reason: "bad-destination" };
    // sendMessage does its own membership + block/restriction gating, so a
    // reshare can never reach a conversation the viewer couldn't message
    // normally.
    const sent = await sendMessage(viewerId, input.conversationId, caption?.trim() ?? "", {
      attachments: [{ mediaKind: resolved.mediaKind, mediaUrl: resolved.mediaUrl, thumbnailUrl: resolved.thumbnailUrl ?? undefined }],
    });
    if (!sent.ok) return { ok: false, reason: "forbidden" };
    await notifyAuthorOfReshare({ authorId: resolved.authorId, viewerId, destination, source });
    return { ok: true };
  }

  if (destination === "story") {
    // 0313: the resharer's own story settings apply to their new story, as they do in the composer
    const prefs = await readStorySettings(db, viewerId);
    const { data: created, error } = await db
      .from("stories")
      .insert({
        audience: prefs.defaultAudience,
        allow_reshare: prefs.allowReshare,
        allow_replies: prefs.replies !== "off",
        user_id: viewerId,
        media_url: resolved.mediaUrl,
        media_kind: resolved.mediaKind,
        caption: caption?.trim() || null,
        // a reshared video keeps its cover (0083), so the story ring and viewer never show a blank frame
        ...(resolved.thumbnailUrl ? { thumbnail_url: resolved.thumbnailUrl } : {}),
        ...(source === "story"
          ? { reshared_from_story_id: sourceId, reshared_from_user_id: resolved.authorId }
          : source === "post"
            ? { reshared_from_user_id: resolved.authorId }
            : {}),
      })
      .select("id")
      .maybeSingle();
    // 42703 = the provenance columns (0081) aren't applied yet — retry without
    // them so the reshare itself still works, same stance as /api/stories'
    // `format` insert.
    if (error?.code === "42703" && prefs.defaultAudience !== "close_friends") {
      const { data: plain } = await db
        .from("stories")
        .insert({
          user_id: viewerId,
          media_url: resolved.mediaUrl,
          media_kind: resolved.mediaKind,
          caption: caption?.trim() || null,
        })
        .select("id")
        .maybeSingle();
      if (!plain) return { ok: false, reason: "failed" };
      await notifyAuthorOfReshare({ authorId: resolved.authorId, viewerId, destination, source });
      return { ok: true, storyId: plain.id as string };
    }
    if (error || !created) return { ok: false, reason: "failed" };
    await notifyAuthorOfReshare({ authorId: resolved.authorId, viewerId, destination, source });
    return { ok: true, storyId: created.id as string };
  }

  // post | reel — both are `posts` rows; `format` is what separates the feed
  // from the Reels product (see the feed-reels-split notes).
  const { data: prof } = await db.from("profiles").select("handle, is_suspended").eq("id", viewerId).maybeSingle();
  if (!prof?.handle || prof.is_suspended) return { ok: false, reason: "forbidden" };

  const cover = resolved.mediaKind === "image" ? resolved.mediaUrl : resolved.thumbnailUrl;
  const base = {
    publisher_id: viewerId,
    source_url: resolved.mediaUrl,
    // The same media reshared by two different people must not collide on the
    // unique source-url hash, and resharing it twice yourself shouldn't either
    // — salt it per publisher + source row.
    source_url_hash: createHash("sha256").update(`${resolved.mediaUrl}:${viewerId}:${sourceId}`).digest("hex"),
    platform: "frenz",
    media_kind: resolved.mediaKind,
    title: (caption ?? "").slice(0, 300),
    media_url: resolved.mediaUrl,
    thumbnail_url: cover,
    visibility: "public",
    status: "published",
    // a mature source stays mature in every copy
    is_nsfw: resolved.mature === true,
  };
  const format = destination === "reel" ? "reel" : "feed";

  const first = await db.from("posts").insert({ ...base, format }).select("id").maybeSingle();
  let post = first.data;
  if (first.error?.code === "42703") {
    ({ data: post } = await db.from("posts").insert(base).select("id").maybeSingle());
  }
  if (!post) return { ok: false, reason: "failed" };

  await bustHomeFeedCache(viewerId);
  await notifyAuthorOfReshare({ authorId: resolved.authorId, viewerId, destination, source, postId: post.id as string });
  return { ok: true, postId: post.id as string };
}

/** The author's own switch. Only the publisher may flip it. */
export async function setReshareAllowed(
  viewerId: string,
  source: ReshareSource,
  sourceId: string,
  allowed: boolean,
): Promise<{ ok: boolean }> {
  // a post's reach is its own visibility setting, not this switch
  if (!hasSupabase || source === "post") return { ok: false };
  const db = createAdminClient();
  const table = source === "message" ? "messages" : "stories";
  const ownerColumn = source === "message" ? "sender_id" : "user_id";
  const { error } = await db
    .from(table)
    .update({ allow_reshare: allowed })
    .eq("id", sourceId)
    .eq(ownerColumn, viewerId); // authorship enforced in the WHERE, not read-then-write
  return { ok: !error };
}
