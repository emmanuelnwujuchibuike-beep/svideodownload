import { createAdminClient } from "@/lib/supabase/admin";

/* Browser-safe constants, types and pure helpers live in ./time-capsules-shared.ts — a client
   component imports them from there, so this module (and its service-role
   queries) never reaches a browser bundle. Re-exported for server callers. */
import { MESSAGE_MAX, MIN_SEAL_MS, TITLE_MAX, type TimeCapsule } from "./time-capsules-shared";
export * from "./time-capsules-shared";

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

interface TimeCapsuleRow {
  id: string;
  title: string;
  message: string;
  unlock_at: string;
  created_at: string;
}

/** Owner-only, soonest-unlocking first. Best-effort: a missing table
 *  (migration 0099 not yet applied) or any error yields an empty list rather
 *  than breaking the profile — same fail-closed convention as every other
 *  optional plane in this file's siblings. */
export async function getTimeCapsules(userId: string | null): Promise<TimeCapsule[]> {
  if (!userId || !hasSupabase) return [];
  try {
    const { data } = await createAdminClient()
      .from("time_capsules")
      .select("id, title, message, unlock_at, created_at")
      .eq("user_id", userId)
      .order("unlock_at", { ascending: true });
    const now = Date.now();
    return ((data ?? []) as TimeCapsuleRow[]).map((r) => {
      const locked = new Date(r.unlock_at).getTime() > now;
      return {
        id: r.id,
        title: r.title,
        message: locked ? null : r.message, // redacted at the source, not just in the UI
        unlockAt: r.unlock_at,
        createdAt: r.created_at,
        locked,
      };
    });
  } catch {
    return [];
  }
}

export type SealResult = { ok: true } | { ok: false; status: 400 | 500; error: string };

/**
 * Seal a capsule for `userId` — the one write the website (/api/time-capsules) and the app
 * (/api/v1/app/time-capsules) share. The caller has already resolved the member from its own session;
 * the row is written under that id only, so nobody can seal into another member's capsules.
 */
export async function sealTimeCapsule(userId: string, input: { title?: unknown; message?: unknown; unlockAt?: unknown }, now: number = Date.now()): Promise<SealResult> {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const message = typeof input.message === "string" ? input.message.trim() : "";
  const at = typeof input.unlockAt === "string" ? Date.parse(input.unlockAt) : NaN;
  if (!title) return { ok: false, status: 400, error: "Give your capsule a title." };
  if (title.length > TITLE_MAX) return { ok: false, status: 400, error: `Keep the title under ${TITLE_MAX} characters.` };
  if (!message) return { ok: false, status: 400, error: "Write something to seal." };
  if (message.length > MESSAGE_MAX) return { ok: false, status: 400, error: `Keep the message under ${MESSAGE_MAX} characters.` };
  if (Number.isNaN(at)) return { ok: false, status: 400, error: "Invalid unlock date." };
  if (at < now + MIN_SEAL_MS) return { ok: false, status: 400, error: "Pick a date at least an hour from now — that's what makes it a capsule." };
  try {
    const { error } = await createAdminClient()
      .from("time_capsules")
      .insert({ user_id: userId, title, message, unlock_at: new Date(at).toISOString() });
    return error ? { ok: false, status: 500, error: "Couldn't seal your capsule." } : { ok: true };
  } catch {
    return { ok: false, status: 500, error: "Couldn't seal your capsule." };
  }
}
