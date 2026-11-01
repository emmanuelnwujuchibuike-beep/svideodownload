import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  STORY SETTINGS — audience, hide-from and the replies rule (0313, 2026-10-31)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-10-31: "some story features is showing not built, build it perfectly.
 * Build all story features professionally." Settings → Stories showed "Story privacy"
 * and "Story replies" as NOT BUILT YET. This is the one place their rules live:
 *
 *   audience        per story: "everyone" (whoever may see the author's stories at all —
 *                   lib/social/story-audience.ts) or "close_friends" (only the friends the
 *                   author starred as favourites, friend_favorites 0021 — the same "close
 *                   friends" the repost audience and smart delivery use).
 *   hidden from     people the author never shows a story to, whatever else is true.
 *   replies         "everyone" who can see the story, "following" (people the author
 *                   follows), or "off". The per-story "Allow replies" switch (0288) still
 *                   applies on top: both must allow a reply.
 *   allow reshare   the default for new stories' "Allow resharing" (stories.allow_reshare, 0081).
 *
 * The SQL twin is story_view_access (0313); the reply route and the rings both read here.
 * Pure functions first (tested), then the server reads. Every read FAILS CLOSED for
 * visibility (an unreadable hide-list hides the story) and falls back to the defaults
 * for the settings row (an unapplied 0313 is the old behaviour, which is "everyone").
 */

export type StoryAudienceChoice = "everyone" | "close_friends";
export type StoryReplyRule = "everyone" | "following" | "off";

export interface StorySettings {
  defaultAudience: StoryAudienceChoice;
  replies: StoryReplyRule;
  allowReshare: boolean;
}

export const DEFAULT_STORY_SETTINGS: StorySettings = { defaultAudience: "everyone", replies: "everyone", allowReshare: true };

export const STORY_AUDIENCE_OPTIONS: { key: StoryAudienceChoice; label: string; blurb: string }[] = [
  { key: "everyone", label: "Everyone who can see your stories", blurb: "Follows your profile's privacy: public, followers-only or private." },
  { key: "close_friends", label: "Close friends", blurb: "Only the friends you star as favourites. They see a green ring." },
];

export const STORY_REPLY_OPTIONS: { key: StoryReplyRule; label: string; blurb: string }[] = [
  { key: "everyone", label: "Everyone", blurb: "Anyone who can see the story can reply or react." },
  { key: "following", label: "People you follow", blurb: "Only people you follow back can reply or react." },
  { key: "off", label: "Off", blurb: "Nobody can reply to or react to your stories." },
];

export function parseAudience(v: unknown): StoryAudienceChoice | null {
  return v === "everyone" || v === "close_friends" ? v : null;
}

export function parseReplyRule(v: unknown): StoryReplyRule | null {
  return v === "everyone" || v === "following" || v === "off" ? v : null;
}

/** A settings row → settings. Anything unrecognised is the default (never wider than "everyone"). */
export function settingsFromRow(row: { default_audience?: unknown; replies?: unknown; allow_reshare?: unknown } | null | undefined): StorySettings {
  if (!row) return { ...DEFAULT_STORY_SETTINGS };
  return {
    defaultAudience: parseAudience(row.default_audience) ?? "everyone",
    replies: parseReplyRule(row.replies) ?? "everyone",
    allowReshare: typeof row.allow_reshare === "boolean" ? row.allow_reshare : true,
  };
}

/**
 * May this viewer see THIS story, given they may see the author's stories at all?
 * The per-story half of story_view_access (0313). `closeFriend` = the author starred the viewer.
 */
export function storyItemVisible(input: { audience: StoryAudienceChoice | string | null | undefined; self: boolean; hidden: boolean; closeFriend: boolean }): boolean {
  if (input.self) return true;
  if (input.hidden) return false;
  const audience = input.audience ?? "everyone";
  if (audience === "everyone") return true;
  if (audience === "close_friends") return input.closeFriend;
  return false; // an audience this build does not know is the narrowest, never the widest
}

/** May this viewer reply to / react to this story? Both the author's rule AND the story's own switch must allow it. */
export function replyAllowed(input: { rule: StoryReplyRule; storySwitch: boolean | null | undefined; authorFollowsViewer: boolean; self: boolean }): boolean {
  if (input.self) return false;
  if (input.storySwitch === false) return false;
  if (input.rule === "off") return false;
  if (input.rule === "following") return input.authorFollowsViewer;
  return true;
}

/* ───────────────────────────── server reads ───────────────────────────── */

// a structural client type, never an import of the service-role module: the settings page (a client component)
// imports this file for its option lists, and lib/supabase/admin must never reach a browser bundle
type Db = SupabaseClient;

const MISSING = /story_settings|story_hidden_from|42P01|does not exist|schema cache/;

/** One member's settings — the defaults when they never saved any, or 0313 is not applied. */
export async function readStorySettings(db: Db, userId: string): Promise<StorySettings> {
  try {
    const { data, error } = await db.from("story_settings").select("default_audience, replies, allow_reshare").eq("user_id", userId).maybeSingle();
    if (error) return { ...DEFAULT_STORY_SETTINGS };
    return settingsFromRow(data as Record<string, unknown> | null);
  } catch {
    return { ...DEFAULT_STORY_SETTINGS };
  }
}

/** The rules every story ring needs for ONE viewer and a set of authors, in one round trip. */
export interface ViewerStoryRules {
  /** authors who hid their stories from this viewer */
  hiddenBy: Set<string>;
  /** authors who starred this viewer as a close friend */
  closeFriendOf: Set<string>;
  /** authors who follow this viewer (for the "people you follow" reply rule) */
  followsViewer: Set<string>;
  /** each author's reply rule (absent = "everyone") */
  replyRule: Map<string, StoryReplyRule>;
  /** false when the hide-list could not be read: every other author's story is then withheld (fails closed) */
  known: boolean;
}

export async function viewerStoryRules(db: Db, viewerId: string | null, authorIds: readonly string[]): Promise<ViewerStoryRules> {
  const out: ViewerStoryRules = { hiddenBy: new Set(), closeFriendOf: new Set(), followsViewer: new Set(), replyRule: new Map(), known: true };
  const others = authorIds.filter((id) => id !== viewerId);
  if (others.length === 0) return out;
  // URL-sized chunks (an .in() list rides in the query string), read in parallel
  const chunks: string[][] = [];
  for (let i = 0; i < others.length && i < 1500; i += 150) chunks.push(others.slice(i, i + 150));
  type Res = { data: unknown[] | null; error: { message?: string } | null } | null;
  const none = Promise.resolve({ data: [], error: null } as Res);
  const parts = await Promise.all(
    chunks.map((ids) =>
      Promise.all([
        viewerId ? (db.from("story_hidden_from").select("owner_id").eq("hidden_id", viewerId).in("owner_id", ids) as unknown as Promise<Res>) : none,
        viewerId ? (db.from("friend_favorites").select("user_id").eq("friend_id", viewerId).in("user_id", ids) as unknown as Promise<Res>) : none,
        viewerId ? (db.from("follows").select("follower_id").eq("following_id", viewerId).in("follower_id", ids) as unknown as Promise<Res>) : none,
        db.from("story_settings").select("user_id, replies").in("user_id", ids) as unknown as Promise<Res>,
      ]).catch(() => [null, null, null, null] as Res[]),
    ),
  );
  for (const [hidden, close, follows, rules] of parts) {
    if (!hidden || (hidden.error && !MISSING.test(hidden.error.message ?? ""))) out.known = false;
    for (const r of (hidden?.data ?? []) as { owner_id: string }[]) out.hiddenBy.add(r.owner_id);
    for (const r of (close?.data ?? []) as { user_id: string }[]) out.closeFriendOf.add(r.user_id);
    for (const r of (follows?.data ?? []) as { follower_id: string }[]) out.followsViewer.add(r.follower_id);
    for (const r of (rules?.data ?? []) as { user_id: string; replies: unknown }[]) out.replyRule.set(r.user_id, parseReplyRule(r.replies) ?? "everyone");
  }
  return out;
}
