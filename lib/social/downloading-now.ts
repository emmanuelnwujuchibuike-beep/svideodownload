import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * "Chat and meet others downloading on Frenz at the moment" (owner 2026-12-12): REAL members who saved something in the
 * last few minutes — never a made-up face (truth rule). Only people who could be suggested anyway:
 *   · a public, active profile with a handle (not hidden, suspended or being deleted)
 *   · not opted out of recommendations (privacy_settings.show_in_recommendations)
 *   · not the viewer, not already a friend, no request pending either way, no block either way
 * What they downloaded is never read or returned — only that they are here now.
 */
// an hour (2026-12-12): 15 minutes found nobody on a quiet hour, so the owner never saw it
export const DOWNLOADING_NOW_WINDOW_MS = 60 * 60_000;

export interface DownloadingNowPerson {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
}

export async function downloadingNow(viewerId: string, limit = 6): Promise<DownloadingNowPerson[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - DOWNLOADING_NOW_WINDOW_MS).toISOString();
  // newest first, through downloads_created_at_idx (0139); only the user ids
  const { data: recent, error } = await db
    .from("downloads")
    .select("user_id")
    .gte("created_at", since)
    .not("user_id", "is", null)
    .neq("user_id", viewerId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !recent?.length) return [];
  const ids = [...new Set((recent as { user_id: string }[]).map((r) => r.user_id))].slice(0, 60);
  if (!ids.length) return [];

  const [profilesRes, privacyRes, friendsRes, requestsRes, blocksRes] = await Promise.all([
    db.from("profiles").select("id, handle, display_name, avatar_url, is_suspended, is_hidden, visibility, deletion_requested_at").in("id", ids),
    db.from("privacy_settings").select("user_id, show_in_recommendations").in("user_id", ids),
    db.from("friendships").select("user_low, user_high").or(`user_low.eq.${viewerId},user_high.eq.${viewerId}`).limit(2000),
    db.from("friend_requests").select("sender_id, receiver_id").eq("status", "pending").or(`sender_id.eq.${viewerId},receiver_id.eq.${viewerId}`).limit(1000),
    db.from("blocks").select("blocker_id, blocked_id").or(`blocker_id.eq.${viewerId},blocked_id.eq.${viewerId}`).limit(2000),
  ]);
  if (profilesRes.error) return [];
  const optedOut = new Set(((privacyRes.data ?? []) as { user_id: string; show_in_recommendations: boolean | null }[]).filter((p) => p.show_in_recommendations === false).map((p) => p.user_id));
  const exclude = new Set<string>();
  for (const f of (friendsRes.data ?? []) as { user_low: string; user_high: string }[]) exclude.add(f.user_low === viewerId ? f.user_high : f.user_low);
  for (const r of (requestsRes.data ?? []) as { sender_id: string; receiver_id: string }[]) exclude.add(r.sender_id === viewerId ? r.receiver_id : r.sender_id);
  for (const b of (blocksRes.data ?? []) as { blocker_id: string; blocked_id: string }[]) exclude.add(b.blocker_id === viewerId ? b.blocked_id : b.blocker_id);

  type P = { id: string; handle: string | null; display_name: string | null; avatar_url: string | null; is_suspended: boolean | null; is_hidden: boolean | null; visibility: string | null; deletion_requested_at: string | null };
  const byId = new Map(((profilesRes.data ?? []) as P[]).map((p) => [p.id, p]));
  const out: DownloadingNowPerson[] = [];
  // keep the "most recent first" order of the downloads
  for (const id of ids) {
    const p = byId.get(id);
    if (!p || !p.handle || p.is_suspended || p.is_hidden || p.deletion_requested_at || (p.visibility ?? "public") !== "public") continue;
    if (optedOut.has(id) || exclude.has(id)) continue;
    out.push({ id, handle: p.handle, name: (p.display_name ?? "").trim() || p.handle, avatarUrl: p.avatar_url });
    if (out.length >= limit) break;
  }
  return out;
}
