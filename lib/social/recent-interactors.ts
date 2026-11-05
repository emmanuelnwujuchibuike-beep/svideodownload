import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";

/**
 * The people a member has RECENTLY interacted with (owner, 2026-11-05: "users they interact with should receive push
 * and email when they post or upload a story or anything, as long as they interacted and chatted recently").
 *
 * Within the last RECENT_DAYS, either way round:
 *   · chat — anyone who sent a message in a conversation the member is in, and the other person of any one-to-one
 *     chat the member wrote in;
 *   · posts — anyone who liked or commented on the member's posts, and the authors of posts the member liked or
 *     commented on.
 *
 * Read-only and bounded (each read is capped; a failed read contributes nobody — the caller still applies blocks,
 * mutes, visibility and dedupe on whoever this returns). Never includes the member themselves.
 */
export const RECENT_DAYS = 14;
const ROW_CAP = 2000;

type Db = ReturnType<typeof createAdminClient>;

async function rows<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  try {
    const { data, error } = await q;
    return error ? [] : ((data ?? []) as T[]);
  } catch {
    return [];
  }
}

function chunks<T>(xs: readonly T[], n = 300): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

export async function recentInteractors(db: Db, memberId: string, now: Date = new Date()): Promise<string[]> {
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  const found = new Set<string>();

  // ── chat ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const mine = await rows<{ conversation_id: string }>(db.from("conversation_members").select("conversation_id").eq("user_id", memberId).is("left_at", null).limit(ROW_CAP));
  const convIds = [...new Set(mine.map((r) => r.conversation_id))];
  for (const c of chunks(convIds)) {
    const msgs = await rows<{ conversation_id: string; sender_id: string }>(
      db.from("messages").select("conversation_id, sender_id").in("conversation_id", c).gte("created_at", since).limit(ROW_CAP),
    );
    const iWroteIn = new Set<string>();
    for (const m of msgs) {
      if (m.sender_id === memberId) iWroteIn.add(m.conversation_id);
      else found.add(m.sender_id);
    }
    // the other person of a one-to-one chat the member wrote in, even if they have not answered yet
    if (iWroteIn.size) {
      const members = await rows<{ conversation_id: string; user_id: string }>(
        db.from("conversation_members").select("conversation_id, user_id").in("conversation_id", [...iWroteIn]).is("left_at", null).limit(ROW_CAP),
      );
      const byConv = new Map<string, string[]>();
      for (const r of members) byConv.set(r.conversation_id, [...(byConv.get(r.conversation_id) ?? []), r.user_id]);
      for (const ids of byConv.values()) if (ids.length === 2) for (const id of ids) found.add(id);
    }
  }

  // ── posts: they engaged with mine ──────────────────────────────────────────────────────────────────────────────
  const myPosts = await rows<{ id: string }>(db.from("posts").select("id").eq("publisher_id", memberId).order("created_at", { ascending: false }).limit(500));
  for (const c of chunks(myPosts.map((p) => p.id))) {
    const [likes, comments] = await Promise.all([
      rows<{ user_id: string }>(db.from("post_reactions").select("user_id").in("post_id", c).gte("created_at", since).limit(ROW_CAP)),
      rows<{ author_id: string }>(db.from("post_comments").select("author_id").in("post_id", c).gte("created_at", since).limit(ROW_CAP)),
    ]);
    for (const r of likes) found.add(r.user_id);
    for (const r of comments) found.add(r.author_id);
  }

  // ── posts: I engaged with theirs ───────────────────────────────────────────────────────────────────────────────
  const [iLiked, iCommented] = await Promise.all([
    rows<{ post_id: string }>(db.from("post_reactions").select("post_id").eq("user_id", memberId).gte("created_at", since).limit(ROW_CAP)),
    rows<{ post_id: string }>(db.from("post_comments").select("post_id").eq("author_id", memberId).gte("created_at", since).limit(ROW_CAP)),
  ]);
  const touched = [...new Set([...iLiked, ...iCommented].map((r) => r.post_id))];
  for (const c of chunks(touched)) {
    const authors = await rows<{ publisher_id: string }>(db.from("posts").select("publisher_id").in("id", c).limit(ROW_CAP));
    for (const r of authors) found.add(r.publisher_id);
  }

  found.delete(memberId);
  return [...found];
}

/** 07:00–22:00 in Lagos — the only hours a push or email goes (owner: "none must be midnight or late night in Nigeria Lagos time"). */
export function lagosDaytime(now: Date = new Date()): boolean {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(now));
  return h >= 7 && h < 22;
}
