import { after } from "next/server";

import { emit } from "@/lib/platform/event-bus";
import { sendPushToUser } from "@/lib/push/web-push";
import { flagsOf, isAccountVisibleTo } from "@/lib/social/account-visibility";
import { listConversations } from "@/lib/social/messages";
import { requestFiltered } from "@/lib/privacy/enforce";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveLabelInput } from "@/lib/social/graph/labels";
import {
  expireStaleRequests,
  ignoredRequestIds,
  mutualFriendCount,
  recentlyRefused,
  requestContexts,
  requestPolicyOf,
  sameNoteSentToday,
  senderFacts,
  type RequestContext,
} from "@/lib/social/friend-requests/server";
import { NOTE_MAX, noteProblem, policyAllows, requestAllowance, type RequestSource } from "@/lib/social/friend-requests/trust";

/**
 * Frenz Connect — friendships (mutual, request-based; distinct from follows).
 * All writes run through here with the service role so blocks, anti-spam, the
 * in-app notification row and device push stay consistent. Migration 0020.
 *
 * Smart reminder (from the Feature 1 / Friend Request specs): when a request is
 * accepted, `reminder_due_at` is set 5 minutes out. `sendFriendReminders()` then
 * sends the sender ONE "Start chatting 👋" nudge — unless a conversation between
 * the pair already exists, which cancels it silently. Never duplicates.
 */

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

const REMINDER_DELAY_MS = 5 * 60 * 1000;

export type FriendshipState = "self" | "friends" | "outgoing" | "incoming" | "none";

export interface FriendProfile {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface FriendRequestItem {
  id: string;
  note: string | null;
  createdAt: string;
  user: FriendProfile; // the other party (sender for incoming, receiver for outgoing)
  /** Incoming only (Feature 19 · Part 2): mutual friends, time on Frenz, where it came from. */
  context?: RequestContext | undefined;
}

export interface FriendItem {
  since: string;
  /** Private per-viewer star — favorites always sort to the top of the hub. */
  favorite: boolean;
  /** Last DM activity with this friend (null = never chatted). */
  lastChatAt: string | null;
  /** Unread messages from this friend. */
  unread: number;
  user: FriendProfile;
}

interface ProfileRow {
  id: string;
  handle: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_verified: boolean | null;
}

function toProfile(r: ProfileRow): FriendProfile {
  return {
    id: r.id,
    handle: r.handle ?? "",
    displayName: r.display_name || (r.handle ? `@${r.handle}` : "Frenz user"),
    avatarUrl: r.avatar_url,
    isVerified: !!r.is_verified,
  };
}

async function loadProfiles(
  db: ReturnType<typeof createAdminClient>,
  ids: string[],
): Promise<Map<string, FriendProfile>> {
  if (ids.length === 0) return new Map();
  const { data } = await db
    .from("profiles")
    .select("id, handle, display_name, avatar_url, is_verified")
    .in("id", ids);
  return new Map(((data as ProfileRow[]) ?? []).map((r) => [r.id, toProfile(r)]));
}

/**
 * Just the viewer's incoming pending requests — a light slice of
 * friendsOverview for surfaces that only need the Requests list (the
 * Messages page's "Requests" tab from the owner's inbox mockup) without
 * paying for friends + outgoing + activity too.
 */
export async function listIncomingFriendRequests(userId: string, limit = 30): Promise<FriendRequestItem[]> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("friend_requests")
      .select("id, sender_id, note, created_at")
      .eq("receiver_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(limit);
    const ignored = await ignoredRequestIds(db, userId);
    const rows = ((data as { id: string; sender_id: string; note: string | null; created_at: string }[]) ?? []).filter((r) => !ignored.has(r.id));
    after(() => expireStaleRequests(db, userId).catch(() => {}));
    if (rows.length === 0) return [];
    const [profiles, contexts] = await Promise.all([
      loadProfiles(db, [...new Set(rows.map((r) => r.sender_id))]),
      requestContexts(db, userId, rows).catch(() => new Map<string, RequestContext>()),
    ]);
    return rows
      .map((r): FriendRequestItem | null => {
        const user = profiles.get(r.sender_id);
        return user ? { id: r.id, note: r.note, createdAt: r.created_at, user, context: contexts.get(r.id) } : null;
      })
      .filter((x): x is FriendRequestItem => !!x);
  } catch {
    return [];
  }
}

async function eitherBlocked(
  db: ReturnType<typeof createAdminClient>,
  a: string,
  b: string,
): Promise<boolean> {
  const { count } = await db
    .from("blocks")
    .select("blocker_id", { head: true, count: "exact" })
    .or(`and(blocker_id.eq.${a},blocked_id.eq.${b}),and(blocker_id.eq.${b},blocked_id.eq.${a})`);
  return (count ?? 0) > 0;
}

async function areFriends(
  db: ReturnType<typeof createAdminClient>,
  a: string,
  b: string,
): Promise<boolean> {
  const [low, high] = pair(a, b);
  const { count } = await db
    .from("friendships")
    .select("user_low", { head: true, count: "exact" })
    .eq("user_low", low)
    .eq("user_high", high);
  return (count ?? 0) > 0;
}

/** Relationship between viewer and target, for rendering the profile button. */
export async function friendshipState(viewerId: string, targetId: string): Promise<FriendshipState> {
  if (!hasSupabase) return "none";
  if (viewerId === targetId) return "self";
  try {
    const db = createAdminClient();
    if (await areFriends(db, viewerId, targetId)) return "friends";
    const { data: pending } = await db
      .from("friend_requests")
      .select("sender_id")
      .eq("status", "pending")
      .or(
        `and(sender_id.eq.${viewerId},receiver_id.eq.${targetId}),and(sender_id.eq.${targetId},receiver_id.eq.${viewerId})`,
      )
      .limit(1)
      .maybeSingle();
    if (!pending) return "none";
    return pending.sender_id === viewerId ? "outgoing" : "incoming";
  } catch {
    return "none";
  }
}

/** Ids of a user's friends (both directions of the canonical pair). */
async function friendIds(db: ReturnType<typeof createAdminClient>, userId: string): Promise<string[]> {
  const { data } = await db
    .from("friendships")
    .select("user_low, user_high")
    .or(`user_low.eq.${userId},user_high.eq.${userId}`);
  return ((data as { user_low: string; user_high: string }[]) ?? []).map((r) =>
    r.user_low === userId ? r.user_high : r.user_low,
  );
}

/** Total friendships for a user (profile stats). */
export async function friendsCount(userId: string): Promise<number> {
  if (!hasSupabase) return 0;
  try {
    const db = createAdminClient();
    const { count } = await db
      .from("friendships")
      .select("user_low", { head: true, count: "exact" })
      .or(`user_low.eq.${userId},user_high.eq.${userId}`);
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** How many friends `a` and `b` share (shown in the request modal). */
export async function mutualFriendsCount(a: string, b: string): Promise<number> {
  if (!hasSupabase) return 0;
  try {
    const db = createAdminClient();
    const [fa, fb] = await Promise.all([friendIds(db, a), friendIds(db, b)]);
    const set = new Set(fa);
    return fb.filter((id) => set.has(id)).length;
  } catch {
    return 0;
  }
}

export type FriendActionResult =
  | { ok: true; state: FriendshipState }
  | {
      ok: false;
      reason:
        | "self" | "blocked" | "exists" | "incoming" | "cap" | "unavailable"
        // Feature 19 · Part 2 — the trust workflow (lib/social/friend-requests/trust.ts)
        | "policy" | "cooldown" | "hourly" | "paused" | "note_link" | "note_contact" | "note_repeated";
    };

/** Send a friend request (with optional ≤150-char note). Notifies + pushes the receiver. */
export async function sendFriendRequest(
  senderId: string,
  receiverId: string,
  note?: string | null,
  source: RequestSource | null = null,
): Promise<FriendActionResult> {
  if (!hasSupabase) return { ok: false, reason: "unavailable" };
  if (senderId === receiverId) return { ok: false, reason: "self" };
  try {
    const db = createAdminClient();

    const { data: profs } = await db
      .from("profiles")
      .select("id, is_suspended, is_hidden, handle, is_verified")
      .in("id", [senderId, receiverId]);
    const rows = (profs ?? []) as { id: string; is_suspended: boolean; is_hidden: boolean; handle: string | null; is_verified?: boolean }[];
    const rec = rows.find((r) => r.id === receiverId);
    const me = rows.find((r) => r.id === senderId);
    if (!rec || !rec.handle) return { ok: false, reason: "unavailable" };
    if (await eitherBlocked(db, senderId, receiverId)) return { ok: false, reason: "blocked" };
    if (await areFriends(db, senderId, receiverId)) return { ok: false, reason: "exists" };

    // Ordering matters: this runs AFTER the areFriends check, so an existing
    // friendship still reports "exists" rather than being masked as unavailable.
    //
    // A hidden account (migration 0082) is confined to the friends it ALREADY
    // has, so a NEW friend request is exactly what a hide should stop — in both
    // directions. Nobody can request a hidden stranger (they can't see them to
    // begin with), and a hidden account can't request its way to new people.
    // Reaching here means the two are not friends, so each is a stranger to the
    // other as far as the visibility rule is concerned.
    if (!isAccountVisibleTo(flagsOf(rec), "stranger") || !isAccountVisibleTo(flagsOf(me), "stranger"))
      return { ok: false, reason: "unavailable" };

    // If they already asked *you*, don't create a crossing request — surface theirs.
    const { count: incoming } = await db
      .from("friend_requests")
      .select("id", { head: true, count: "exact" })
      .eq("sender_id", receiverId)
      .eq("receiver_id", senderId)
      .eq("status", "pending");
    if ((incoming ?? 0) > 0) return { ok: false, reason: "incoming" };

    /*
      Feature 19 · Part 2 — the Adaptive Trust Workflow (friend-requests/trust.ts).
      Order: the receiver's own rule first (who may ask), then the pair (a recent
      decline), then the sender's behaviour (adaptive allowance), then the note.
      Each refusal names what to do, never a score.
    */
    const policy = await requestPolicyOf(db, receiverId);
    if (policy !== "everyone") {
      const mutualFriends = policy === "friends_of_friends" ? await mutualFriendCount(db, senderId, receiverId) : 0;
      if (!policyAllows(policy, { mutualFriends, verified: !!me?.is_verified })) return { ok: false, reason: "policy" };
    }
    if (await recentlyRefused(db, senderId, receiverId)) return { ok: false, reason: "cooldown" };

    const allowance = requestAllowance(await senderFacts(db, senderId));
    if (!allowance.ok) return { ok: false, reason: allowance.reason === "daily" ? "cap" : allowance.reason };

    const trimmed = note?.trim().slice(0, NOTE_MAX) || null;
    if (trimmed) {
      const problem = noteProblem(trimmed, await sameNoteSentToday(db, senderId, trimmed));
      if (problem) return { ok: false, reason: `note_${problem}` };
    }

    // `source` is 0216's column — before it runs, the request is still sent, without it
    let { error } = await db
      .from("friend_requests")
      .insert({ sender_id: senderId, receiver_id: receiverId, note: trimmed, ...(source ? { source } : {}) });
    if (error && source && error.code !== "23505") {
      ({ error } = await db.from("friend_requests").insert({ sender_id: senderId, receiver_id: receiverId, note: trimmed }));
    }
    // Unique pending index — a duplicate send is an idempotent success.
    if (error && error.code !== "23505") return { ok: false, reason: "unavailable" };

    // 0232 (Part 17): the receiver's friend-request filters file it quietly — sent, reviewable, not notified
    if (!error && (await requestFiltered(db, senderId, receiverId))) {
      const { data: reqRow } = await db.from("friend_requests").select("id").eq("sender_id", senderId).eq("receiver_id", receiverId).eq("status", "pending").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (reqRow) await db.from("friend_request_ignores").upsert({ request_id: (reqRow as { id: string }).id, receiver_id: receiverId }, { onConflict: "request_id" }).then(undefined, () => {});
      emit("friend.requested", { senderId, receiverId, source });
      return { ok: true, state: "outgoing" };
    }
    if (!error) {
      await db
        .from("notifications")
        .insert({ user_id: receiverId, actor_id: senderId, type: "friend_request" })
        .then(() => {});
      // after(), not bare void — see the identical comment in
      // lib/social/messages.ts's sendMessage(); same Vercel freeze risk.
      after(() =>
        notifyPush(db, senderId, receiverId, {
          verb: "sent you a friend request",
          body: trimmed ?? "",
          url: "/friends",
          tag: `friend-req:${senderId}`,
          actionable: true,
        }),
      );
      emit("friend.requested", { senderId, receiverId, source });
    }
    return { ok: true, state: "outgoing" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * Accept, decline or ignore the pending request the other user sent you.
 *
 *   ignore   (Feature 19 · Part 2) the request leaves YOUR list and stays
 *            pending for the sender — they are never told. Stored apart, in
 *            friend_request_ignores, which only you can read (0216).
 *   accept   may carry `as`: a relationship label ("close_friend", "family",
 *            "colleague", or your own words) applied the moment you accept —
 *            Relationship Categorization™, through the same rules as the labels
 *            API (lib/social/graph/labels.ts).
 */
export async function respondToFriendRequest(
  userId: string,
  otherId: string,
  action: "accept" | "decline" | "ignore",
  opts: { as?: string | null } = {},
): Promise<FriendActionResult> {
  if (!hasSupabase) return { ok: false, reason: "unavailable" };
  try {
    const db = createAdminClient();
    const { data: req } = await db
      .from("friend_requests")
      .select("id, sender_id, note")
      .eq("sender_id", otherId)
      .eq("receiver_id", userId)
      .eq("status", "pending")
      .maybeSingle();
    if (!req) return { ok: false, reason: "unavailable" };

    if (action === "ignore") {
      const { error } = await db
        .from("friend_request_ignores")
        .upsert({ request_id: req.id, receiver_id: userId }, { onConflict: "request_id" });
      // before 0216 there is nowhere to keep a SILENT ignore — and a decline is visible to the
      // sender, the one thing an ignore promises not to be, so it is refused, not substituted
      if (error) return { ok: false, reason: "unavailable" };
      await db.from("notifications").delete().eq("user_id", userId).eq("actor_id", otherId).eq("type", "friend_request");
      emit("friend.closed", { senderId: otherId, receiverId: userId, outcome: "ignored" });
      return { ok: true, state: "none" };
    }

    if (action === "decline") {
      await db
        .from("friend_requests")
        .update({ status: "declined", responded_at: new Date().toISOString() })
        .eq("id", req.id)
        .eq("status", "pending");
      emit("friend.closed", { senderId: otherId, receiverId: userId, outcome: "declined" });
      return { ok: true, state: "none" };
    }

    const now = new Date();
    const { error } = await db
      .from("friend_requests")
      .update({
        status: "accepted",
        responded_at: now.toISOString(),
        reminder_due_at: new Date(now.getTime() + REMINDER_DELAY_MS).toISOString(),
      })
      .eq("id", req.id)
      .eq("status", "pending");
    if (error) return { ok: false, reason: "unavailable" };

    const [low, high] = pair(userId, otherId);
    await db
      .from("friendships")
      .upsert({ user_low: low, user_high: high, request_id: req.id }, { onConflict: "user_low,user_high" });

    // Accept As — categorised the moment they become friends (a bad label is skipped, never fatal)
    let label: string | null = null;
    const resolved = opts.as ? resolveLabelInput(opts.as) : null;
    if (resolved && !("error" in resolved)) {
      label = resolved.kind === "builtin" ? resolved.key : resolved.value;
      const { error: labelErr } = await db
        .from("relationship_labels")
        .upsert({ owner_id: userId, subject_id: otherId, label, updated_at: now.toISOString() }, { onConflict: "owner_id,subject_id" });
      if (labelErr) label = null;
    }
    emit("friend.added", { userId, friendId: otherId, label });

    // owner, 2026-11-06: accepting opens the chat. The request's note becomes its first message (the sender's own words)
    // and a line says it was accepted, so the person shows in Messages and either can reply at once. Never fatal.
    await openChatAfterAccept(userId, otherId, (req as { note?: string | null }).note ?? null).catch(() => null);

    await db
      .from("notifications")
      .insert({ user_id: otherId, actor_id: userId, type: "friend_accepted" })
      .then(() => {});
    after(() =>
      notifyPush(db, userId, otherId, {
        verb: "accepted your friend request 🎉",
        body: "",
        url: `/messages/new/${userId}`,
        tag: `friend-acc:${userId}`,
      }),
    );
    return { ok: true, state: "friends" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

async function openChatAfterAccept(acceptorId: string, senderId: string, note: string | null): Promise<void> {
  const { getOrCreateConversation, sendMessage } = await import("./messages");
  const conv = await getOrCreateConversation(acceptorId, senderId);
  if (!conv.ok) return;
  if (note?.trim()) await sendMessage(senderId, conv.id, note.trim().slice(0, 2000));
  await sendMessage(acceptorId, conv.id, "", { metadata: { kind: "system", text: "Request accepted. You can now chat." } });
}

/** Cancel your own pending request (also retracts the receiver's notification). */
export async function cancelFriendRequest(userId: string, otherId: string): Promise<FriendActionResult> {
  if (!hasSupabase) return { ok: false, reason: "unavailable" };
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("friend_requests")
      .update({ status: "cancelled", responded_at: new Date().toISOString() })
      .eq("sender_id", userId)
      .eq("receiver_id", otherId)
      .eq("status", "pending")
      .select("id");
    if ((data ?? []).length > 0) {
      await db
        .from("notifications")
        .delete()
        .eq("user_id", otherId)
        .eq("actor_id", userId)
        .eq("type", "friend_request");
      emit("friend.closed", { senderId: userId, receiverId: otherId, outcome: "cancelled" });
    }
    return { ok: true, state: "none" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** Remove an existing friendship (either side may). Clears both users' stars. */
export async function unfriend(userId: string, otherId: string): Promise<FriendActionResult> {
  if (!hasSupabase) return { ok: false, reason: "unavailable" };
  try {
    const db = createAdminClient();
    const [low, high] = pair(userId, otherId);
    await db.from("friendships").delete().eq("user_low", low).eq("user_high", high);
    await db
      .from("friend_favorites")
      .delete()
      .or(
        `and(user_id.eq.${userId},friend_id.eq.${otherId}),and(user_id.eq.${otherId},friend_id.eq.${userId})`,
      );
    emit("friend.removed", { userId, friendId: otherId });
    return { ok: true, state: "none" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** Star/unstar a friend (private to the viewer). Requires an actual friendship. */
export async function setFriendFavorite(
  userId: string,
  friendId: string,
  on: boolean,
): Promise<boolean> {
  if (!hasSupabase) return false;
  try {
    const db = createAdminClient();
    if (on) {
      if (!(await areFriends(db, userId, friendId))) return false;
      const { error } = await db
        .from("friend_favorites")
        .upsert({ user_id: userId, friend_id: friendId }, { onConflict: "user_id,friend_id" });
      return !error;
    }
    await db.from("friend_favorites").delete().eq("user_id", userId).eq("friend_id", friendId);
    return true;
  } catch {
    return false;
  }
}

export interface FriendActivityItem {
  postId: string;
  title: string;
  mediaKind: string | null;
  createdAt: string;
  user: FriendProfile;
}

export interface FriendsOverview {
  /** The signed-in viewer (for the Friend Orbit centerpiece). */
  viewer: FriendProfile | null;
  friends: FriendItem[];
  incoming: FriendRequestItem[];
  outgoing: FriendRequestItem[];
  /** Recent PUBLIC posts by friends (last 7 days) — the live activity strip. */
  activity: FriendActivityItem[];
}

/** Everything the /friends hub needs, in one call. */
export async function friendsOverview(userId: string, limit = 100): Promise<FriendsOverview> {
  if (!hasSupabase) return { viewer: null, friends: [], incoming: [], outgoing: [], activity: [] };
  try {
    const db = createAdminClient();
    const [{ data: fr }, { data: inc }, { data: out }, { data: fav }, convs] = await Promise.all([
      db
        .from("friendships")
        .select("user_low, user_high, created_at")
        .or(`user_low.eq.${userId},user_high.eq.${userId}`)
        .order("created_at", { ascending: false })
        .limit(limit),
      db
        .from("friend_requests")
        .select("id, sender_id, note, created_at")
        .eq("receiver_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from("friend_requests")
        .select("id, receiver_id, note, created_at")
        .eq("sender_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(50),
      db.from("friend_favorites").select("friend_id").eq("user_id", userId),
      // Last-activity + unread per friend, from the DM inbox.
      listConversations(userId),
    ]);
    const favorites = new Set(((fav as { friend_id: string }[]) ?? []).map((r) => r.friend_id));
    // Direct conversations only — a friend's "last chat" here means a 1:1
    // thread with them specifically, not a group they happen to share.
    const chatByFriend = new Map(
      convs.filter((c) => c.type === "direct" && c.other).map((c) => [c.other!.id, { lastAt: c.lastAt, unread: c.unreadCount }]),
    );

    const friendships = (fr as { user_low: string; user_high: string; created_at: string }[]) ?? [];
    // Feature 19 · Part 2: ignored requests leave the list; stale ones expire; each card gets its context
    const ignored = await ignoredRequestIds(db, userId);
    const incomingRows = ((inc as { id: string; sender_id: string; note: string | null; created_at: string }[]) ?? []).filter((r) => !ignored.has(r.id));
    after(() => expireStaleRequests(db, userId).catch(() => {}));
    const contexts = await requestContexts(db, userId, incomingRows).catch(() => new Map<string, RequestContext>());
    const outgoingRows = (out as { id: string; receiver_id: string; note: string | null; created_at: string }[]) ?? [];

    const ids = new Set<string>([userId]);
    for (const f of friendships) ids.add(f.user_low === userId ? f.user_high : f.user_low);
    for (const r of incomingRows) ids.add(r.sender_id);
    for (const r of outgoingRows) ids.add(r.receiver_id);
    const profiles = await loadProfiles(db, [...ids]);

    const item = (id: string): FriendProfile | null => profiles.get(id) ?? null;

    // Live activity: recent public posts by friends. Public-only on purpose —
    // a friends-hub surface must never widen a post's audience.
    const friendIdList = friendships.map((f) => (f.user_low === userId ? f.user_high : f.user_low));
    let activity: FriendActivityItem[] = [];
    if (friendIdList.length > 0) {
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const { data: acts } = await db
        .from("posts")
        .select("id, publisher_id, title, media_kind, created_at")
        .in("publisher_id", friendIdList)
        .eq("status", "published")
        .eq("visibility", "public")
        .gte("created_at", weekAgo)
        .order("created_at", { ascending: false })
        .limit(8);
      activity = ((acts as { id: string; publisher_id: string; title: string | null; media_kind: string | null; created_at: string }[]) ?? [])
        .map((p) => {
          const u = item(p.publisher_id);
          return u
            ? { postId: p.id, title: p.title ?? "a new post", mediaKind: p.media_kind, createdAt: p.created_at, user: u }
            : null;
        })
        .filter((x): x is FriendActivityItem => !!x);
    }

    return {
      viewer: item(userId),
      activity,
      friends: friendships
        .map((f) => {
          const u = item(f.user_low === userId ? f.user_high : f.user_low);
          if (!u) return null;
          const chat = chatByFriend.get(u.id);
          return {
            since: f.created_at,
            favorite: favorites.has(u.id),
            lastChatAt: chat?.lastAt ?? null,
            unread: chat?.unread ?? 0,
            user: u,
          };
        })
        .filter((x): x is FriendItem => !!x)
        // Favorites always on top (spec), newest friendship first within each group.
        .sort((a, b) => Number(b.favorite) - Number(a.favorite)),
      incoming: incomingRows
        .map((r): FriendRequestItem | null => {
          const u = item(r.sender_id);
          return u ? { id: r.id, note: r.note, createdAt: r.created_at, user: u, context: contexts.get(r.id) } : null;
        })
        .filter((x): x is FriendRequestItem => !!x),
      outgoing: outgoingRows
        .map((r) => {
          const u = item(r.receiver_id);
          return u ? { id: r.id, note: r.note, createdAt: r.created_at, user: u } : null;
        })
        .filter((x): x is FriendRequestItem => !!x),
    };
  } catch {
    return { viewer: null, friends: [], incoming: [], outgoing: [], activity: [] };
  }
}

/**
 * Smart reminder worker: for accepted requests 5+ minutes old with no reminder
 * yet, nudge the SENDER once — "Start chatting 👋" — unless the pair already has
 * a conversation (auto-cancel). Safe to call often; cheap when nothing is due.
 */
export async function sendFriendReminders(): Promise<number> {
  if (!hasSupabase) return 0;
  try {
    const db = createAdminClient();
    const { data } = await db
      .from("friend_requests")
      .select("id, sender_id, receiver_id")
      .eq("status", "accepted")
      .eq("reminder_sent", false)
      .lte("reminder_due_at", new Date().toISOString())
      .limit(50);
    const due = (data as { id: string; sender_id: string; receiver_id: string }[]) ?? [];
    if (due.length === 0) return 0;

    let sent = 0;
    for (const r of due) {
      // Mark first — even if the send fails we never risk a duplicate nudge.
      await db.from("friend_requests").update({ reminder_sent: true }).eq("id", r.id);

      const [low, high] = pair(r.sender_id, r.receiver_id);
      const { count } = await db
        .from("conversations")
        .select("id", { head: true, count: "exact" })
        .eq("user_low", low)
        .eq("user_high", high);
      if ((count ?? 0) > 0) continue; // they're already chatting — auto-cancel

      await db
        .from("notifications")
        .insert({ user_id: r.sender_id, actor_id: r.receiver_id, type: "friend_reminder" })
        .then(() => {});
      const { data: friend } = await db
        .from("profiles")
        .select("display_name, handle, avatar_url")
        .eq("id", r.receiver_id)
        .maybeSingle();
      const name =
        (friend?.display_name as string) || (friend?.handle ? `@${friend.handle as string}` : "your new friend");
      await sendPushToUser(r.sender_id, {
        title: `Start chatting with ${name} 👋`,
        body: "You're now friends on Frenz — say hello.",
        url: `/messages/new/${r.receiver_id}`,
        icon: (friend?.avatar_url as string | null) ?? undefined,
        tag: `friend-rem:${r.receiver_id}`,
      });
      sent++;
    }
    return sent;
  } catch {
    return 0;
  }
}

// Opportunistic runner — lets reminders fire near-on-time without dedicated cron
// infra: hot API routes call this and it self-throttles per server instance.
// (`reminder_sent` guarantees at-most-once even across instances.)
let lastReminderRun = 0;
export function runFriendRemindersSoon(): void {
  const now = Date.now();
  if (now - lastReminderRun < 60_000) return;
  lastReminderRun = now;
  void sendFriendReminders();
}

/** Actor-name push shared by request/accept events. */
async function notifyPush(
  db: ReturnType<typeof createAdminClient>,
  actorId: string,
  recipientId: string,
  opts: { verb: string; body: string; url: string; tag: string; actionable?: boolean },
): Promise<void> {
  try {
    const { data: actor } = await db
      .from("profiles")
      .select("display_name, handle, avatar_url")
      .eq("id", actorId)
      .maybeSingle();
    const name =
      (actor?.display_name as string) || (actor?.handle ? `@${actor.handle as string}` : "Someone");
    await sendPushToUser(recipientId, {
      // rich identity (2026-10-12): the person is the title, what happened is the text
      title: name,
      body: `${opts.verb.charAt(0).toUpperCase()}${opts.verb.slice(1)}${opts.body ? ` · ${opts.body}` : ""}`,
      url: opts.url,
      icon: (actor?.avatar_url as string | null) ?? undefined,
      tag: opts.tag,
      // Accept/Decline buttons act directly on this request, no need to open
      // the app — public/sw/push.js calls POST /api/friends/{actorId} itself.
      ...(opts.actionable
        ? { actorId, actions: [{ action: "accept", title: "Accept" }, { action: "decline", title: "Decline" }] }
        : {}),
    });
  } catch {
    /* push is best-effort */
  }
}
