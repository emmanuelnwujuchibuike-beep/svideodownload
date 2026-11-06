import "server-only";

import { type EngagementCategory, type EngagementPrefs, parseEngagementPrefs } from "@/lib/notifications/campaigns/prefs";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Reading and saving the member's per-category channel choices — notification_settings.engagement_prefs (0322),
 * the ONE store for them (lib/notifications/campaigns/prefs.ts reads it everywhere else). Phase 3, 2026-11-03.
 *
 * A save changes ONE channel of ONE category, and nothing else on the row: the global switches (notifications,
 * push, optional email, marketing), quiet hours, Do Not Disturb and the category switches are untouched — and
 * they still win at send time, whatever is chosen here (segments.ts planChannels, sendSmartPush, emailMember).
 *
 * The object is read, changed and written back, so two saves a moment apart (the push and the email switch of
 * the same row) could overwrite each other. Each write is therefore a compare-and-set on the row's `updated_at`,
 * retried on a clash, so neither tap is lost.
 */

type Db = ReturnType<typeof createAdminClient>;
const PRE_0322 = (m: string) => /engagement_prefs|column|schema cache|does not exist/i.test(m);

export async function getEngagementPrefs(userId: string, db: Db = createAdminClient()): Promise<{ prefs: EngagementPrefs; ready: boolean }> {
  const { data, error } = await db.from("notification_settings").select("engagement_prefs").eq("user_id", userId).maybeSingle();
  if (error) return { prefs: parseEngagementPrefs(null), ready: !PRE_0322(error.message) };
  return { prefs: parseEngagementPrefs((data as { engagement_prefs?: unknown } | null)?.engagement_prefs), ready: true };
}

/**
 * `updated_at` is the compare-and-set token, so two saves in the same millisecond must not write the same value —
 * the second would then match the first's token and overwrite it. Postgres keeps microseconds; a random
 * microsecond part makes two same-millisecond saves share a token one time in a thousand (and that one still
 * only loses a toggle the member can see and tap again).
 */
function casStamp(): string {
  const iso = new Date().toISOString(); // 2026-11-03T12:00:00.123Z
  return `${iso.slice(0, 23)}${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}Z`;
}

export type SaveResult = { ok: true; prefs: EngagementPrefs } | { ok: false; status: number; error: string };

/** Set one channel of one category for the SESSION member (the route passes the session user — never an id from the request). */
export async function setEngagementChannel(userId: string, category: EngagementCategory, channel: "push" | "email", on: boolean, db: Db = createAdminClient()): Promise<SaveResult> {
  // owner, 2026-11-06: activity push is always on and is not switched here (the global switches stop pushes)
  if (channel === "push" && !on) return { ok: false, status: 400, error: "Push for this stays on. Turn notifications off above or in your phone's settings." };
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await db.from("notification_settings").select("engagement_prefs, updated_at").eq("user_id", userId).maybeSingle();
    if (error) return PRE_0322(error.message) ? { ok: false, status: 503, error: "These choices arrive with the next update." } : { ok: false, status: 500, error: "Couldn't save." };
    const row = data as { engagement_prefs?: unknown; updated_at?: string | null } | null;
    const current = parseEngagementPrefs(row?.engagement_prefs);
    const next: EngagementPrefs = { ...current, [category]: { ...current[category], [channel]: on } };
    const at = casStamp();
    if (!row) {
      // no settings row yet: create it with only this — every other column keeps its default
      const ins = await db.from("notification_settings").insert({ user_id: userId, engagement_prefs: next, updated_at: at });
      if (!ins.error) return { ok: true, prefs: next };
      if ((ins.error as { code?: string }).code === "23505") continue; // created a moment ago by another save — read it again
      return PRE_0322(ins.error.message) ? { ok: false, status: 503, error: "These choices arrive with the next update." } : { ok: false, status: 500, error: "Couldn't save." };
    }
    let q = db.from("notification_settings").update({ engagement_prefs: next, updated_at: at }).eq("user_id", userId);
    q = row.updated_at ? q.eq("updated_at", row.updated_at) : q.is("updated_at", null);
    const { data: hit, error: upErr } = await q.select("user_id");
    if (upErr) return { ok: false, status: 500, error: "Couldn't save." };
    if (((hit ?? []) as unknown[]).length) return { ok: true, prefs: next };
    // someone saved in between: read again and apply this change on top of theirs
  }
  return { ok: false, status: 409, error: "That changed somewhere else a moment ago. Try again." };
}
