import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Friend activity (owner, 2026-11-27, migration 0328): someone you recently chatted or interacted with — or asked to
 * hear from — posted or added a story. Two switches of the member's own, notification_settings.friend_activity_push
 * and .friend_activity_email:
 *
 *   PUSH  ON by default.   "I told you before that email push should be default off, not the push."
 *   EMAIL OFF by default.  The member opts in. Until 0328 is applied there is no switch to opt in with, so no
 *                          friend-activity email is sent at all — off is the default the owner asked for.
 *
 * The global controls still apply on top (master / push / news category / quiet hours for push, the optional-email
 * switch for email) — these only decide whether friend activity uses each channel.
 */
export interface FriendActivityPrefs {
  push: boolean;
  email: boolean;
}

export const DEFAULT_FRIEND_ACTIVITY_PREFS: FriendActivityPrefs = { push: true, email: false };

const MISSING = (m: string) => /friend_activity_(push|email)|column|schema cache|does not exist/i.test(m);
const CHUNK = 500;

/** A stored row → the member's choice; anything not explicitly set reads as the default. */
export function prefsFromRow(r: { friend_activity_push?: unknown; friend_activity_email?: unknown } | null | undefined): FriendActivityPrefs {
  return { push: r?.friend_activity_push !== false, email: r?.friend_activity_email === true };
}

export async function getFriendActivityPrefs(userId: string): Promise<FriendActivityPrefs & { ready: boolean }> {
  try {
    const { data, error } = await createAdminClient().from("notification_settings").select("friend_activity_push, friend_activity_email").eq("user_id", userId).maybeSingle();
    if (error) return { ...DEFAULT_FRIEND_ACTIVITY_PREFS, ready: !MISSING(error.message) };
    return { ...prefsFromRow(data as Record<string, unknown> | null), ready: true };
  } catch {
    return { ...DEFAULT_FRIEND_ACTIVITY_PREFS, ready: true };
  }
}

/**
 * The choices of everyone about to be told, in chunks (one query per 500, never one per person). A member with no row
 * gets the defaults. A failed read keeps push on (the global push controls still apply) and sends NO email — an
 * optional email is never sent on a guess.
 */
export async function friendActivityPrefsFor(userIds: readonly string[]): Promise<Map<string, FriendActivityPrefs>> {
  const out = new Map<string, FriendActivityPrefs>(userIds.map((id) => [id, { ...DEFAULT_FRIEND_ACTIVITY_PREFS }]));
  try {
    const db = createAdminClient();
    for (let i = 0; i < userIds.length; i += CHUNK) {
      const { data, error } = await db.from("notification_settings").select("user_id, friend_activity_push, friend_activity_email").in("user_id", userIds.slice(i, i + CHUNK));
      if (error) return out;
      for (const r of (data ?? []) as { user_id: string; friend_activity_push?: unknown; friend_activity_email?: unknown }[]) out.set(r.user_id, prefsFromRow(r));
    }
  } catch {
    /* defaults stand */
  }
  return out;
}

/** Save the given switch(es) for the member's own row. Only what was sent is written. */
export async function setFriendActivityPrefs(userId: string, patch: Partial<FriendActivityPrefs>): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
  if (typeof patch.push === "boolean") row.friend_activity_push = patch.push;
  if (typeof patch.email === "boolean") row.friend_activity_email = patch.email;
  if (!("friend_activity_push" in row) && !("friend_activity_email" in row)) return { ok: false, status: 400, error: "Nothing to save." };
  // upsert with only these columns: an existing row keeps every other setting; a new row gets the table defaults
  const { error } = await createAdminClient().from("notification_settings").upsert(row, { onConflict: "user_id" });
  if (!error) return { ok: true };
  return MISSING(error.message) ? { ok: false, status: 503, error: "Friend activity settings arrive with the next update." } : { ok: false, status: 500, error: "Couldn't save." };
}
