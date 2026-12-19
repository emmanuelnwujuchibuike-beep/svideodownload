import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { JOURNAL_CONTENT_MAX } from "./journal-constants";
import { PROFILE_MOODS } from "./profile-moods";

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
/** How many recent entries the profile rail shows — a private journal is not
 *  a feed to paginate on the profile itself; older entries still exist and
 *  are readable via the API, just not all loaded onto the page at once. */
export const JOURNAL_RAIL_LIMIT = 20;

export interface JournalEntry {
  id: string;
  content: string;
  mood: string | null;
  createdAt: string;
}

interface JournalEntryRow {
  id: string;
  content: string;
  mood: string | null;
  created_at: string;
}

/** Owner-only, newest first. Best-effort: a missing table (migration 0100
 *  not yet applied) or any error yields an empty list rather than breaking
 *  the profile. Never called for a visitor — a journal is always private. */
export async function getJournalEntries(userId: string | null, limit: number = JOURNAL_RAIL_LIMIT): Promise<JournalEntry[]> {
  if (!userId || !hasSupabase) return [];
  try {
    const { data } = await createAdminClient()
      .from("journal_entries")
      .select("id, content, mood, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(limit);
    return ((data ?? []) as JournalEntryRow[]).map((r) => ({
      id: r.id,
      content: r.content,
      mood: r.mood,
      createdAt: r.created_at,
    }));
  } catch {
    return [];
  }
}

export type JournalWrite = { ok: true } | { ok: false; status: 400 | 500; error: string };

/**
 * Write a private entry for `userId` — shared by the website (/api/journal) and the app
 * (/api/v1/app/journal). The caller resolved the member from its own session; the mood must be one of the
 * profile's own moods (or none).
 */
export async function writeJournalEntry(userId: string, input: { content?: unknown; mood?: unknown }): Promise<JournalWrite> {
  const content = typeof input.content === "string" ? input.content.trim() : "";
  if (!content) return { ok: false, status: 400, error: "Write something first." };
  if (content.length > JOURNAL_CONTENT_MAX) return { ok: false, status: 400, error: `Keep it under ${JOURNAL_CONTENT_MAX} characters.` };
  const rawMood = input.mood == null || input.mood === "" ? null : input.mood;
  if (rawMood !== null && !(PROFILE_MOODS as readonly unknown[]).includes(rawMood)) return { ok: false, status: 400, error: "Pick a mood from the list." };
  try {
    const { error } = await createAdminClient().from("journal_entries").insert({ user_id: userId, content, mood: rawMood as string | null });
    return error ? { ok: false, status: 500, error: "Couldn't save your entry." } : { ok: true };
  } catch {
    return { ok: false, status: 500, error: "Couldn't save your entry." };
  }
}
