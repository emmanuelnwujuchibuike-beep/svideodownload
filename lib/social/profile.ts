import "server-only";

import { relationshipPrivacy } from "@/lib/social/graph/store";
import { planBadgeAudience, type PlanBadgeAudience } from "@/lib/social/plan-badge";
import { cacheDelete, getCachedUnlessOwn } from "@/lib/cache";

/** The 30-second profile cache's key, per (handle, viewer) — one place, so saving can clear exactly it. */
function publicProfileKey(norm: string, viewerId: string | null): string {
  return `pubprofile:${norm}:${viewerId ?? "anon"}`;
}

/**
 * After the owner saves their profile, their own view and the signed-out view are read fresh at once (owner,
 * 2026-11-01: a new cover "doesn't update until I leave the app and come back" — the owner's copy was cached for
 * 30 s). Another viewer's copy still expires within those 30 seconds. Best effort.
 */
export async function forgetPublicProfile(handle: string, ownerId: string): Promise<void> {
  const norm = handle.trim().toLowerCase().replace(/^@/, "");
  // the signed-out copy, the owner's (never written any more, cleared for a copy left from before), and their Home header
  await Promise.all([cacheDelete(publicProfileKey(norm, ownerId)), cacheDelete(publicProfileKey(norm, null)), cacheDelete(`home:profile:${ownerId}`)]).catch(() => {});
}
import type { BillingPlan } from "@/lib/monetization/types";
import { flagsOf, isAccountVisibleTo, relationTo } from "@/lib/social/account-visibility";
import type { RequestPolicy } from "@/lib/social/friend-requests/trust";
import type { FollowPolicy } from "@/lib/social/follow-policy";
import { friendIdSet } from "@/lib/social/friend-ids";
import { PROFILE_ACCENTS } from "@/lib/social/profile-moods";
import { HANDLE_RE, RESERVED_HANDLES } from "@/lib/social/profile-url";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Social profile data layer. Reads use the service-role client and apply
 * visibility/blocks in code so callers can distinguish "private" (show a gated
 * state) from "not found" (404). Privacy ALWAYS overrides — a restricted viewer
 * never receives bio/links/counts beyond the minimal card.
 */

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

export type Visibility = "public" | "followers" | "private";

export interface PublicProfile {
  id: string;
  handle: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  website: string | null;
  visibility: Visibility;
  isVerified: boolean;
  followersCount: number;
  followingCount: number;
  createdAt: string;
  /** True when the viewer can only see the minimal card (private/followers). */
  restricted: boolean;
  /** The viewer's relationship to this profile. */
  isOwner: boolean;
  isFollowing: boolean;
  /** True when the VIEWER has blocked this profile. */
  viewerHasBlocked: boolean;
}

/* ------------------------------- handles -------------------------------- */

// one format and one reserved list, shared with the /:handle routing (lib/social/profile-url.ts, 2026-10-17):
// a handle may never take a path the app uses (/feed, /reels, /ai, a category hub …)
export { HANDLE_RE } from "@/lib/social/profile-url";

/** Normalises a raw handle and validates it. Returns null if invalid/reserved. */
export function normalizeHandle(raw: string): string | null {
  const h = raw.trim().toLowerCase().replace(/^@/, "");
  if (!HANDLE_RE.test(h) || RESERVED_HANDLES.has(h)) return null;
  return h;
}

/* -------------------------------- reads --------------------------------- */

interface ProfileRow {
  id: string;
  email: string | null;
  handle: string | null;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  website: string | null;
  visibility: Visibility;
  is_verified: boolean;
  is_suspended: boolean;
  /** Admin hide (0082): friends-only. Distinct from is_suspended's full lockout. */
  is_hidden: boolean;
  followers_count: number;
  following_count: number;
  created_at: string;
}

const SELECT =
  "id, email, handle, display_name, bio, avatar_url, banner_url, website, visibility, is_verified, is_suspended, is_hidden, followers_count, following_count, created_at";

function fallbackName(row: ProfileRow): string {
  return row.display_name || (row.handle ? `@${row.handle}` : "Member");
}

async function relationship(
  db: ReturnType<typeof createAdminClient>,
  viewerId: string | null,
  targetId: string,
): Promise<{ isFollowing: boolean; blockedByTarget: boolean; viewerHasBlocked: boolean }> {
  if (!viewerId) return { isFollowing: false, blockedByTarget: false, viewerHasBlocked: false };
  const [follow, blockedBy, blocked] = await Promise.all([
    db.from("follows").select("follower_id", { head: true, count: "exact" })
      .eq("follower_id", viewerId).eq("following_id", targetId),
    db.from("blocks").select("blocker_id", { head: true, count: "exact" })
      .eq("blocker_id", targetId).eq("blocked_id", viewerId),
    db.from("blocks").select("blocker_id", { head: true, count: "exact" })
      .eq("blocker_id", viewerId).eq("blocked_id", targetId),
  ]);
  return {
    isFollowing: (follow.count ?? 0) > 0,
    blockedByTarget: (blockedBy.count ?? 0) > 0,
    viewerHasBlocked: (blocked.count ?? 0) > 0,
  };
}

/**
 * WHY a profile can't be shown — so the page explains instead of answering "Page not found" (owner, 2026-11-05: "I
 * don't ever want to experience not found pages … it should show … you have been blocked by the user").
 *
 *   blocked      the person blocked the viewer
 *   unavailable  the account exists but is suspended or hidden from this viewer
 *   missing      no account has this handle (most often: it was renamed)
 *
 * Only read on the rare miss, after `getPublicProfile` answered null. A database error reads as "unavailable" —
 * never "missing", which would tell the viewer the person doesn't exist.
 */
export type ProfileMissReason = "blocked" | "unavailable" | "missing";

/** 0323: keep the handle an account just gave up, so /old-handle can redirect. Best effort — never fails a rename. */
export async function rememberOldHandle(oldHandle: string, userId: string): Promise<void> {
  const norm = oldHandle.trim().toLowerCase();
  if (!hasSupabase || !norm) return;
  try {
    await createAdminClient().from("handle_history").upsert({ old_handle: norm, user_id: userId, changed_at: new Date().toISOString() }, { onConflict: "old_handle" });
  } catch {
    /* before 0323 runs, or a blip: the rename stands, the old link just isn't redirected */
  }
}

/**
 * 0323: the CURRENT handle of the account that used to have `handle` — only asked after no live profile has it, so a
 * handle someone else took always shows that person. null when it was never anyone's, or the table isn't there yet.
 */
export async function currentHandleFor(handle: string): Promise<string | null> {
  const norm = handle.trim().toLowerCase().replace(/^@/, "");
  if (!hasSupabase || !HANDLE_RE.test(norm)) return null;
  try {
    const db = createAdminClient();
    const { data } = await db.from("handle_history").select("user_id").eq("old_handle", norm).maybeSingle();
    const userId = (data as { user_id?: string } | null)?.user_id;
    if (!userId) return null;
    const { data: p } = await db.from("profiles").select("handle").eq("id", userId).maybeSingle();
    const now = (p as { handle?: string | null } | null)?.handle ?? null;
    return now && now !== norm ? now : null;
  } catch {
    return null;
  }
}
export async function explainProfileMiss(handle: string, viewerId: string | null): Promise<ProfileMissReason> {
  const norm = handle.trim().toLowerCase().replace(/^@/, "");
  if (!hasSupabase || !HANDLE_RE.test(norm)) return "missing";
  try {
    const db = createAdminClient();
    const { data, error } = await db.from("profiles").select("id").eq("handle", norm).maybeSingle();
    if (error) return "unavailable";
    const id = (data as { id: string } | null)?.id;
    if (!id) return "missing";
    if (viewerId && viewerId !== id) {
      const { blockedByTarget } = await relationship(db, viewerId, id);
      if (blockedByTarget) return "blocked";
    }
    return "unavailable";
  } catch {
    return "unavailable";
  }
}

/** Public profile by handle, with privacy applied for `viewerId` (null = anon). */
export async function getPublicProfile(
  handle: string,
  viewerId: string | null,
): Promise<PublicProfile | null> {
  if (!hasSupabase) return null;
  const norm = handle.trim().toLowerCase().replace(/^@/, "");
  if (!HANDLE_RE.test(norm)) return null;
  // Cached 30s per (handle, viewer) via Upstash — the profile is the most-viewed
  // page after home, so this cuts a lot of repeat DB reads. Failures throw (below)
  // so a blip is never cached; the caller degrades to notFound for that render.
  try {
    // the owner's own view is never cached (getCachedUnlessOwn): a save is visible on their very next look
    return await getCachedUnlessOwn(publicProfileKey(norm, viewerId), 30, () => loadPublicProfile(norm, viewerId), (p) => !!viewerId && !!p && p.id === viewerId);
  } catch {
    return null;
  }
}

async function loadPublicProfile(norm: string, viewerId: string | null): Promise<PublicProfile | null> {
  const db = createAdminClient();
  // Handles are stored lowercased, so match exactly — NOT with ilike, whose
  // `_`/`%` would be treated as wildcards (handles allow underscores).
  const { data, error } = await db
    .from("profiles")
    .select(SELECT)
    .eq("handle", norm)
    .maybeSingle();
  if (error) throw error; // don't cache a DB failure as "not found"
  const row = data as ProfileRow | null;
  if (!row) return null;

  // A suspension 404s for everyone; an admin hide 404s for strangers but stays
  // fully visible to the account's friends (migration 0082). `getPublicProfile`
  // caches per (handle, viewer), so a friend's hit can never be served to a
  // stranger — that cache key is what makes this safe to decide here.
  if (!isAccountVisibleTo(flagsOf(row), relationTo(row.id, viewerId, await friendIdSet(viewerId)))) return null;

  const isOwner = viewerId === row.id;
  const { isFollowing, blockedByTarget, viewerHasBlocked } = isOwner
    ? { isFollowing: false, blockedByTarget: false, viewerHasBlocked: false }
    : await relationship(db, viewerId, row.id);

  // A block by the target hides the profile entirely (treat as not found).
  if (blockedByTarget) return null;

  const restricted =
    !isOwner &&
    (row.visibility === "private" ||
      (row.visibility === "followers" && !isFollowing));

  return {
    id: row.id,
    handle: row.handle ?? "",
    displayName: fallbackName(row),
    bio: restricted ? null : row.bio,
    avatarUrl: row.avatar_url,
    bannerUrl: restricted ? null : row.banner_url,
    website: restricted ? null : row.website,
    visibility: row.visibility,
    isVerified: row.is_verified,
    followersCount: restricted ? 0 : row.followers_count,
    followingCount: restricted ? 0 : row.following_count,
    createdAt: row.created_at,
    restricted,
    isOwner,
    isFollowing,
    viewerHasBlocked,
  };
}

export interface OwnProfile {
  id: string;
  handle: string | null;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  website: string | null;
  visibility: Visibility;
}

/** The signed-in user's own editable profile fields. */
export async function getOwnProfile(userId: string): Promise<OwnProfile | null> {
  if (!hasSupabase) return null;
  try {
    const db = createAdminClient();
    const { data } = await db.from("profiles").select(SELECT).eq("id", userId).maybeSingle();
    const row = data as ProfileRow | null;
    if (!row) return null;
    return {
      id: row.id,
      handle: row.handle,
      displayName: row.display_name,
      bio: row.bio,
      avatarUrl: row.avatar_url,
      bannerUrl: row.banner_url,
      website: row.website,
      visibility: row.visibility,
    };
  } catch {
    return null;
  }
}

/** The hex for a stored accent key, or null (unset / unknown key). */
export function accentHex(key: string | null | undefined): string | null {
  if (!key) return null;
  return PROFILE_ACCENTS.find((a) => a.key === key)?.hex ?? null;
}

export interface ProfileExtras {
  status: string | null;
  mood: string | null;
  accent: string | null;
}

/**
 * A profile's optional status + mood + accent, read through a DEDICATED query so
 * the profile and account pages never break if migrations 0095/0096 haven't been
 * applied yet. It first tries all three; if `accent` (0096) isn't there it falls
 * back to status+mood (0095); if those aren't there either it degrades to nulls —
 * so the two migrations are fully independent and any order is safe.
 */
export async function getProfileExtras(profileId: string): Promise<ProfileExtras> {
  if (!hasSupabase) return { status: null, mood: null, accent: null };
  const db = createAdminClient();
  try {
    const { data, error } = await db.from("profiles").select("status, mood, accent").eq("id", profileId).maybeSingle();
    if (!error && data) {
      const r = data as { status: string | null; mood: string | null; accent: string | null };
      return { status: r.status?.trim() || null, mood: r.mood || null, accent: r.accent || null };
    }
  } catch {
    /* accent column missing — fall back to status+mood below */
  }
  try {
    const { data, error } = await db.from("profiles").select("status, mood").eq("id", profileId).maybeSingle();
    if (error) return { status: null, mood: null, accent: null };
    const r = data as { status: string | null; mood: string | null } | null;
    return { status: r?.status?.trim() || null, mood: r?.mood || null, accent: null };
  } catch {
    return { status: null, mood: null, accent: null };
  }
}

export type IdentityMode = "photo" | "video" | "avatar";

export interface ProfileMedia {
  videoUrl: string | null;
  avatarUrl: string | null;
  identityMode: IdentityMode;
}

/** The profile's Digital Identity media (migration 0098): a short profile video,
 *  a chosen avatar image, and which identity the profile displays. Read fail-closed
 *  and independently of the other extras, so a missing column degrades to photo/null. */
export async function getProfileMedia(profileId: string): Promise<ProfileMedia> {
  if (!hasSupabase) return { videoUrl: null, avatarUrl: null, identityMode: "photo" };
  try {
    const { data, error } = await createAdminClient()
      .from("profiles")
      .select("profile_video_url, profile_avatar_url, identity_mode")
      .eq("id", profileId)
      .maybeSingle();
    if (error) return { videoUrl: null, avatarUrl: null, identityMode: "photo" };
    const r = data as { profile_video_url: string | null; profile_avatar_url: string | null; identity_mode: string | null } | null;
    const m = r?.identity_mode;
    const identityMode: IdentityMode = m === "video" || m === "avatar" ? m : "photo";
    return { videoUrl: r?.profile_video_url || null, avatarUrl: r?.profile_avatar_url || null, identityMode };
  } catch {
    return { videoUrl: null, avatarUrl: null, identityMode: "photo" };
  }
}

/** The admin reputation adjustment (migration 0097). Read fail-closed so the
 *  profile works before it's applied — a missing column degrades to 0. */
export async function getReputationBonus(profileId: string): Promise<number> {
  if (!hasSupabase) return 0;
  try {
    const { data, error } = await createAdminClient()
      .from("profiles")
      .select("reputation_bonus")
      .eq("id", profileId)
      .maybeSingle();
    if (error) return 0;
    return (data as { reputation_bonus: number | null } | null)?.reputation_bonus ?? 0;
  } catch {
    return 0;
  }
}

export interface PrivacySettings {
  activity_visibility: Visibility;
  followers_visibility: Visibility;
  /** Per-tab visibility for the profile activity tabs (Repost spec §7). */
  reposts_visibility: Visibility;
  likes_visibility: Visibility;
  saves_visibility: Visibility;
  comments_policy: "everyone" | "followers" | "off";
  messages_policy: "everyone" | "followers" | "off";
  allow_indexing: boolean;
  show_in_recommendations: boolean;
  /** Part 11b — granular message-privacy controls. */
  read_receipts_enabled: boolean;
  typing_indicators_enabled: boolean;
  last_seen_visibility: "everyone" | "friends" | "nobody";
  group_invite_policy: "everyone" | "friends" | "nobody";
  /** Migration 0102 — public-by-default, hideable. Reputation shown on the profile;
   *  the Pro/Business (Diamond/Crown) badge shown next to the name. */
  show_reputation: boolean;
  show_plan_badge: boolean;
  /** 0366 — who sees the plan badge (everyone by default); show_plan_badge mirrors it. */
  plan_badge_visibility: PlanBadgeAudience;
  /** 0112 — relationship privacy, read here too so the app's Privacy screen has every setting the website has. */
  friends_visibility?: "public" | "friends" | "private";
  following_visibility?: Visibility;
  show_mutual_connections?: boolean;
  /** Migration 0106 — the profile's total view count, public by default. */
  show_views: boolean;
  /**
   * Migration 0181 — story screenshot alerts. RECIPROCAL: off means this member
   * neither sees who screenshots their stories nor is reported for screenshotting
   * anyone else’s. Default true, like every other public-by-default toggle here.
   */
  story_screenshot_alerts: boolean;
  /** Migration 0122 (Feature 15 Part 5 tranche 4) — comments containing any
   *  of these words (case-insensitive substring) are rejected at post time. */
  muted_comment_keywords: string[];
  /** Migration 0216 (Feature 19 · Part 2) — who may send you a friend request. */
  friend_requests_policy: RequestPolicy;
  /** Migration 0217 (Feature 19 · Part 3) — who may follow you. */
  follow_policy: FollowPolicy;
  /** 0232 (Feature 19 · Part 17) — who can notify you with an @mention */
  mention_policy: ConnectPolicy;
  /** 0232 — who can invite you to collaborate on a post */
  collab_invite_policy: ConnectPolicy;
  /** 0232 — who can put you on a shared memory */
  memory_tag_policy: "friends" | "nobody";
  /** 0232 — friend requests filed quietly instead of notified */
  request_filters: { noPhoto?: boolean; minAccountDays?: number };
  /** 0232 — a Boundary Mode in force, and when it ends (null = until turned off) */
  boundary_mode: string | null;
  boundary_until: string | null;
}

/** 0232: the four-way "who can" used by mentions and collaboration invites. */
export type ConnectPolicy = "everyone" | "following" | "friends" | "nobody";

export const DEFAULT_PRIVACY: PrivacySettings = {
  activity_visibility: "public",
  followers_visibility: "public",
  // Preserve today's behaviour: reposts were public, likes/saves owner-only.
  reposts_visibility: "public",
  likes_visibility: "private",
  saves_visibility: "private",
  comments_policy: "everyone",
  messages_policy: "followers",
  allow_indexing: true,
  show_in_recommendations: true,
  read_receipts_enabled: true,
  typing_indicators_enabled: true,
  last_seen_visibility: "everyone",
  group_invite_policy: "everyone",
  show_reputation: true,
  show_plan_badge: true,
  plan_badge_visibility: "everyone",
  show_views: true,
  story_screenshot_alerts: true,
  muted_comment_keywords: [],
  friend_requests_policy: "everyone",
  follow_policy: "everyone",
  mention_policy: "everyone",
  collab_invite_policy: "everyone",
  memory_tag_policy: "friends",
  request_filters: {},
  boundary_mode: null,
  boundary_until: null,
};

/* ----------------------------- follow lists ----------------------------- */

export interface ListUser {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isVerified: boolean;
  plan: BillingPlan;
  viewerFollows: boolean;
}

/** Batched plan lookup (one query) → id → effective plan. */
async function plansFor(
  db: ReturnType<typeof createAdminClient>,
  ids: string[],
): Promise<Map<string, BillingPlan>> {
  const map = new Map<string, BillingPlan>();
  if (ids.length === 0) return map;
  const { data } = await db
    .from("subscriptions")
    .select("user_id, plan, status")
    .in("user_id", ids)
    .in("status", ["active", "trialing"]);
  for (const r of (data ?? []) as { user_id: string; plan: BillingPlan }[]) {
    map.set(r.user_id, r.plan);
  }
  return map;
}

/** Can `viewerId` see `targetId`'s follower/following lists? */
async function canViewFollows(
  db: ReturnType<typeof createAdminClient>,
  targetId: string,
  viewerId: string | null,
): Promise<boolean> {
  if (viewerId === targetId) return true;
  const { followers_visibility } = await getPrivacySettings(targetId);
  if (followers_visibility === "public") return true;
  if (!viewerId) return false;
  if (followers_visibility === "private") return false;
  // followers-only → viewer must follow the target.
  const { count } = await db
    .from("follows")
    .select("follower_id", { head: true, count: "exact" })
    .eq("follower_id", viewerId)
    .eq("following_id", targetId);
  return (count ?? 0) > 0;
}

async function buildList(
  db: ReturnType<typeof createAdminClient>,
  profileIds: string[],
  viewerId: string | null,
): Promise<ListUser[]> {
  if (profileIds.length === 0) return [];
  const { data: profs } = await db
    .from("profiles")
    .select("id, handle, display_name, avatar_url, bio, is_verified, is_suspended, is_hidden")
    .in("id", profileIds);
  // Follower/following lists: an admin-hidden account (0082) stays listed for its
  // own friends and drops out for everyone else.
  const friends = await friendIdSet(viewerId);
  const rows = ((profs ?? []) as ProfileRow[]).filter(
    (p) => p.handle && isAccountVisibleTo(flagsOf(p), relationTo(p.id, viewerId, friends)),
  );

  const ids = rows.map((r) => r.id);
  const [plans, follows] = await Promise.all([
    plansFor(db, ids),
    viewerId
      ? db.from("follows").select("following_id").eq("follower_id", viewerId).in("following_id", ids)
      : Promise.resolve({ data: [] as { following_id: string }[] }),
  ]);
  const viewerFollowing = new Set(
    ((follows.data ?? []) as { following_id: string }[]).map((f) => f.following_id),
  );

  // Preserve the incoming order (recency from the follows query).
  const byId = new Map(rows.map((r) => [r.id, r]));
  return profileIds
    .map((id) => byId.get(id))
    .filter((r): r is ProfileRow => !!r)
    .map((r) => ({
      id: r.id,
      handle: r.handle ?? "",
      displayName: fallbackName(r),
      avatarUrl: r.avatar_url,
      bio: r.bio,
      isVerified: r.is_verified,
      plan: plans.get(r.id) ?? "free",
      viewerFollows: viewerFollowing.has(r.id),
    }));
}

/** Followers of `targetId`, privacy-gated. Null = not permitted to view. */
export async function listFollowers(
  targetId: string,
  viewerId: string | null,
  limit = 50,
): Promise<ListUser[] | null> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    if (!(await canViewFollows(db, targetId, viewerId))) return null;
    const { data } = await db
      .from("follows")
      .select("follower_id")
      .eq("following_id", targetId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return buildList(db, ((data ?? []) as { follower_id: string }[]).map((r) => r.follower_id), viewerId);
  } catch {
    return [];
  }
}

/** Accounts `targetId` follows, privacy-gated. Null = not permitted to view. */
export async function listFollowing(
  targetId: string,
  viewerId: string | null,
  limit = 50,
): Promise<ListUser[] | null> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    if (!(await canViewFollows(db, targetId, viewerId))) return null;
    const { data } = await db
      .from("follows")
      .select("following_id")
      .eq("follower_id", targetId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return buildList(db, ((data ?? []) as { following_id: string }[]).map((r) => r.following_id), viewerId);
  } catch {
    return [];
  }
}

/** The viewer's own blocked users (for the block-management UI). */
export async function listBlocked(viewerId: string): Promise<ListUser[]> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("blocks")
      .select("blocked_id")
      .eq("blocker_id", viewerId)
      .order("created_at", { ascending: false })
      .limit(100);
    return buildList(db, ((data ?? []) as { blocked_id: string }[]).map((r) => r.blocked_id), viewerId);
  } catch {
    return [];
  }
}

/**
 * Muting (unlike blocking) was previously write-only — a viewer could mute a
 * creator from a feed card's overflow menu, but had no way to ever see or
 * undo it again (confirmed: no reader of `muted_creators` for the muter's own
 * list existed anywhere before Feature 17 Part 14's Trust Dashboard). Mirrors
 * `listBlocked` exactly.
 */
export async function listMutedCreators(viewerId: string): Promise<ListUser[]> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("muted_creators")
      .select("muted_id")
      .eq("muter_id", viewerId)
      .order("created_at", { ascending: false })
      .limit(100);
    return buildList(db, ((data ?? []) as { muted_id: string }[]).map((r) => r.muted_id), viewerId);
  } catch {
    return [];
  }
}

/** A user's privacy settings (defaults if none saved yet). */
const PRIVACY_BASE_COLS =
  "activity_visibility, followers_visibility, reposts_visibility, likes_visibility, saves_visibility, comments_policy, messages_policy, allow_indexing, show_in_recommendations, read_receipts_enabled, typing_indicators_enabled, last_seen_visibility, group_invite_policy";
const PRIVACY_NEW_COLS = "show_reputation, show_plan_badge, show_views"; // migrations 0102 + 0106
const PRIVACY_NEWER_COLS = "muted_comment_keywords"; // migration 0122
const PRIVACY_NEWEST_COLS = "story_screenshot_alerts"; // migration 0181
const PRIVACY_0216_COLS = "friend_requests_policy"; // migration 0216
const PRIVACY_0217_COLS = "follow_policy"; // migration 0217
const PRIVACY_0232_COLS = "mention_policy, collab_invite_policy, memory_tag_policy, request_filters, boundary_mode, boundary_until"; // migration 0232

export async function getPrivacySettings(userId: string): Promise<PrivacySettings> {
  if (!hasSupabase) return DEFAULT_PRIVACY;
  // 0366 rides beside the tiers: before it runs, the audience comes from the older on/off switch
  const [base, badge, rel] = await Promise.all([
    loadPrivacySettings(userId),
    createAdminClient()
      .from("privacy_settings")
      .select("plan_badge_visibility")
      .eq("user_id", userId)
      .maybeSingle()
      .then(
        (r) => (r.error ? null : ((r.data as { plan_badge_visibility?: string } | null) ?? {})),
        () => null,
      ),
    relationshipPrivacy(userId),
  ]);
  const plan_badge_visibility = planBadgeAudience({ plan_badge_visibility: badge?.plan_badge_visibility, show_plan_badge: base.show_plan_badge });
  return {
    ...base,
    plan_badge_visibility,
    show_plan_badge: plan_badge_visibility !== "nobody",
    friends_visibility: rel.friendsVisibility,
    following_visibility: rel.followingVisibility,
    show_mutual_connections: rel.showMutualConnections,
  };
}

async function loadPrivacySettings(userId: string): Promise<PrivacySettings> {
  const db = createAdminClient();
  // Three-tier fallback, oldest columns last — a later migration not being
  // applied yet must never revert an EARLIER, already-live setting to its
  // default (that would be a real privacy regression), so each tier only
  // drops the columns that are actually missing.
  // 0232 first (Part 17); before it runs, the tiers below answer exactly as they always have
  try {
    const { data, error } = await db
      .from("privacy_settings")
      .select(`${PRIVACY_BASE_COLS}, ${PRIVACY_NEW_COLS}, ${PRIVACY_NEWER_COLS}, ${PRIVACY_NEWEST_COLS}, ${PRIVACY_0216_COLS}, ${PRIVACY_0217_COLS}, ${PRIVACY_0232_COLS}`)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
  } catch {
    /* 0232 not applied yet */
  }
  // 0217, then 0216, each as its own tier: a missing newer column drops ONLY that column
  try {
    const { data, error } = await db
      .from("privacy_settings")
      .select(`${PRIVACY_BASE_COLS}, ${PRIVACY_NEW_COLS}, ${PRIVACY_NEWER_COLS}, ${PRIVACY_NEWEST_COLS}, ${PRIVACY_0216_COLS}, ${PRIVACY_0217_COLS}`)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
  } catch {
    /* 0217 not applied yet */
  }
  try {
    const { data, error } = await db
      .from("privacy_settings")
      .select(`${PRIVACY_BASE_COLS}, ${PRIVACY_NEW_COLS}, ${PRIVACY_NEWER_COLS}, ${PRIVACY_NEWEST_COLS}, ${PRIVACY_0216_COLS}`)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
  } catch {
    /* 0216 not applied yet — the tiers below, exactly as before */
  }
  try {
    const { data, error } = await db
      .from("privacy_settings")
      .select(`${PRIVACY_BASE_COLS}, ${PRIVACY_NEW_COLS}, ${PRIVACY_NEWER_COLS}, ${PRIVACY_NEWEST_COLS}`)
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
  } catch {
    try {
      const { data, error } = await db
        .from("privacy_settings")
        .select(`${PRIVACY_BASE_COLS}, ${PRIVACY_NEW_COLS}`)
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
    } catch {
      try {
        const { data } = await db.from("privacy_settings").select(PRIVACY_BASE_COLS).eq("user_id", userId).maybeSingle();
        return { ...DEFAULT_PRIVACY, ...((data ?? {}) as Partial<PrivacySettings>) };
      } catch {
        return DEFAULT_PRIVACY;
      }
    }
  }
}

/**
 * Can a viewer see a profile activity tab governed by `vis`? Owner always can;
 * "public" everyone; "followers" only followers; "private" only the owner. Pure
 * (no DB) — pass the viewer's follow relationship in.
 */
export function tabVisible(vis: Visibility, isOwner: boolean, isFollowing: boolean): boolean {
  if (isOwner) return true;
  if (vis === "public") return true;
  if (vis === "followers") return isFollowing;
  return false;
}
