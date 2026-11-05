import "server-only";

import { parseEngagementPrefs, type CategoryChannels } from "@/lib/notifications/campaigns/prefs";
import type { CampaignDef, CampaignTrigger, FeatureKey } from "@/lib/notifications/campaigns/registry";
import { evaluateCampaign, planChannels, type ChannelInputs, type FeatureUsage, type MemberSnapshot } from "@/lib/notifications/campaigns/segments";
import type { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  WHO IS IN A CAMPAIGN'S AUDIENCE — bounded, batched reads (Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * One page of members at a time (keyset on profiles.id), and ONE read per table per page — never a read per member.
 * The snapshot is what segments.ts decides on (see its header for where each field comes from). Nothing here writes.
 *
 * Presence fallback: a member with no streaks row has never had a visit recorded — their timezone comes from their
 * notification settings (else UTC) and their last visit is the day they joined (segments.ts inactiveDays).
 *
 * Usage is read only for a feature_segment trigger. A usage read that may have been TRUNCATED (it hit its limit)
 * proves use for every member it returned, and nothing for the rest — those members are marked unknown and skipped,
 * never guessed into a segment.
 */

type Db = ReturnType<typeof createAdminClient>;

export const PAGE_SIZE = 100;
const USAGE_LIMIT = 2000;
const HOUR = 3_600_000;

export interface MemberFacts {
  snapshot: MemberSnapshot;
  /** feature usage could not be read completely for this member */
  usageUnknown: boolean;
  channelFacts: Omit<ChannelInputs, "categoryChoice" | "unansweredAllowed"> & { prefs: unknown };
}

/** The account-age bounds a trigger allows, as created_at limits (a cheap, indexed narrowing — 0322 indexes it). */
export function createdBounds(t: CampaignTrigger, now: Date): { after?: string; atOrBefore?: string } {
  const ago = (h: number) => new Date(now.getTime() - h * HOUR).toISOString();
  switch (t.type) {
    case "signup_age":
      return { after: ago(t.toHours), atOrBefore: ago(t.fromHours) };
    case "inactive_days":
      return { atOrBefore: ago(t.minAccountAgeHours) };
    case "feature_segment":
      return { atOrBefore: ago(t.minAccountAgeDays * 24) };
    default:
      return {};
  }
}

/** One page of candidate member ids, after `cursor` (exclusive). `done` when there is nothing after it. */
export async function candidatePage(db: Db, t: CampaignTrigger, now: Date, cursor: string | null, size = PAGE_SIZE): Promise<{ ids: string[]; next: string | null; error: boolean }> {
  const b = createdBounds(t, now);
  let q = db.from("profiles").select("id").order("id", { ascending: true }).limit(size);
  if (b.after) q = q.gt("created_at", b.after);
  if (b.atOrBefore) q = q.lte("created_at", b.atOrBefore);
  if (cursor) q = q.gt("id", cursor);
  const { data, error } = await q;
  if (error) return { ids: [], next: null, error: true };
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id);
  return { ids, next: ids.length === size ? ids[ids.length - 1]! : null, error: false };
}

async function usageOf(db: Db, ids: string[]): Promise<{ used: Record<FeatureKey, Set<string>>; complete: Record<FeatureKey, boolean> }> {
  const read = async (table: string, col: string) => {
    const { data, error } = await db.from(table).select(col).in(col, ids).limit(USAGE_LIMIT);
    const rows = (data ?? []) as unknown as Record<string, string>[];
    return { set: new Set(rows.map((r) => r[col]!)), complete: !error && rows.length < USAGE_LIMIT };
  };
  const [downloads, ai, reels, follows, posts] = await Promise.all([
    read("downloads", "user_id"),
    read("ai_jobs", "user_id"),
    read("post_watch_events", "viewer_id"),
    read("follows", "follower_id"),
    read("posts", "publisher_id"),
  ]);
  return {
    used: { downloads: downloads.set, ai: ai.set, reels: reels.set, social: new Set([...follows.set, ...posts.set]) },
    complete: { downloads: downloads.complete, ai: ai.complete, reels: reels.complete, social: follows.complete && posts.complete },
  };
}

/**
 * Everything the decision needs for a page of members, in one read per table. A failed read of the tables every
 * campaign needs (profiles, settings, age) returns null — the page is skipped, never decided on partial facts.
 */
export async function readMembers(db: Db, ids: string[], opts: { usage: boolean }): Promise<Map<string, MemberFacts> | null> {
  const out = new Map<string, MemberFacts>();
  if (!ids.length) return out;
  const [profiles, streaks, settings, ages, devices, usage] = await Promise.all([
    db.from("profiles").select("id, created_at, email, is_suspended, deletion_requested_at").in("id", ids),
    db.from("streaks").select("user_id, timezone, last_activity_date").in("user_id", ids),
    db.from("notification_settings").select("user_id, quiet_hours_tz, master_enabled, push_enabled, optional_email, marketing_email, engagement_prefs").in("user_id", ids),
    db.from("age_checks").select("user_id, result, eligible_on").in("user_id", ids),
    db.from("push_subscriptions").select("user_id").in("user_id", ids).limit(USAGE_LIMIT),
    opts.usage ? usageOf(db, ids) : Promise.resolve(null),
  ]);
  if (profiles.error || settings.error || ages.error || streaks.error) return null;
  const deviceRows = (devices.data ?? []) as { user_id: string }[];
  // a device read that failed or may be truncated proves devices only for the members it returned
  const withDevice = new Set(deviceRows.map((r) => r.user_id));
  const byUser = <T extends { user_id: string }>(rows: unknown) => new Map(((rows ?? []) as T[]).map((r) => [r.user_id, r]));
  const streakOf = byUser<{ user_id: string; timezone: string | null; last_activity_date: string | null }>(streaks.data);
  const settingsOf = byUser<{ user_id: string; quiet_hours_tz: string | null; master_enabled: boolean | null; push_enabled: boolean | null; optional_email: boolean | null; marketing_email: boolean | null; engagement_prefs: unknown }>(settings.data);
  const ageOf = byUser<{ user_id: string; result: unknown; eligible_on: unknown }>(ages.data);

  for (const p of (profiles.data ?? []) as { id: string; created_at: string; email: string | null; is_suspended: boolean | null; deletion_requested_at: string | null }[]) {
    const st = streakOf.get(p.id);
    const se = settingsOf.get(p.id);
    const ag = ageOf.get(p.id);
    const usageFlags: FeatureUsage = { downloads: false, ai: false, reels: false, social: false };
    let usageUnknown = false;
    if (usage) {
      for (const f of Object.keys(usageFlags) as FeatureKey[]) {
        usageFlags[f] = usage.used[f].has(p.id);
        if (!usageFlags[f] && !usage.complete[f]) usageUnknown = true;
      }
    }
    out.set(p.id, {
      snapshot: {
        userId: p.id,
        createdAt: p.created_at,
        timezone: st?.timezone || se?.quiet_hours_tz || null,
        lastActiveDate: st?.last_activity_date ?? null,
        usage: usageFlags,
        age: ag ? { result: ag.result, eligibleOn: ag.eligible_on } : null,
        suspended: p.is_suspended === true,
        deletionRequested: !!p.deletion_requested_at,
      },
      usageUnknown,
      channelFacts: {
        prefs: se?.engagement_prefs,
        hasPushDevice: withDevice.has(p.id),
        pushAllowed: se?.master_enabled !== false && se?.push_enabled !== false,
        hasEmail: !!p.email && p.email.includes("@"),
        optionalEmail: se?.optional_email !== false,
        marketingEmail: typeof se?.marketing_email === "boolean" ? se.marketing_email : null,
      },
    });
  }
  return out;
}

export function channelInputs(def: Pick<CampaignDef, "category">, f: MemberFacts): ChannelInputs {
  const choice: CategoryChannels = parseEngagementPrefs(f.channelFacts.prefs)[def.category];
  const { prefs: _prefs, ...rest } = f.channelFacts;
  return { ...rest, categoryChoice: choice };
}

/* ── the estimate: the same decisions, no sends, no ledger writes ─────────── */

export interface AudienceEstimate {
  /** members read */
  scanned: number;
  /** in the audience today (age, suspension and trigger rules all pass) */
  matched: number;
  /** of those, reachable on each channel by their own choices and consent (before quiet hours, the local window and the daily cap) */
  reachable: { push: number; email: number; either: number };
  /** why members were not matched or not reachable, by reason (counts only — never who) */
  excluded: Record<string, number>;
  /** the read stopped at its cap or a page failed — every number is a lower bound */
  partial: boolean;
  /** shown with every estimate: what is decided again at delivery time */
  note: string;
}

export const ESTIMATE_NOTE =
  "An estimate, read now. Nothing is sent and nothing is recorded. Every rule is checked again for each member right before delivery: their local sending window, quiet hours and Do Not Disturb, the one-nudge-a-day cap, and their latest choices.";

export async function estimateAudience(db: Db, def: Pick<CampaignDef, "audience" | "category" | "channels" | "trigger">, now: Date, opts: { maxMembers?: number; budgetMs?: number } = {}): Promise<AudienceEstimate> {
  const started = Date.now();
  const max = opts.maxMembers ?? 2000;
  const budget = opts.budgetMs ?? 8000;
  const est: AudienceEstimate = { scanned: 0, matched: 0, reachable: { push: 0, email: 0, either: 0 }, excluded: {}, partial: false, note: ESTIMATE_NOTE };
  const bump = (r: string) => (est.excluded[r] = (est.excluded[r] ?? 0) + 1);
  let cursor: string | null = null;
  for (;;) {
    if (est.scanned >= max || Date.now() - started > budget) {
      est.partial = true;
      break;
    }
    const page = await candidatePage(db, def.trigger, now, cursor);
    if (page.error) {
      est.partial = true;
      break;
    }
    const facts = await readMembers(db, page.ids, { usage: def.trigger.type === "feature_segment" });
    if (!facts) {
      est.partial = true;
      break;
    }
    for (const id of page.ids) {
      const f = facts.get(id);
      if (!f) continue;
      est.scanned++;
      if (f.usageUnknown && def.trigger.type === "feature_segment") {
        bump("usage_unreadable");
        continue;
      }
      const e = evaluateCampaign(def, f.snapshot, now);
      if (!e.due) {
        bump(e.reason);
        continue;
      }
      est.matched++;
      const plan = planChannels(def, channelInputs(def, f));
      if (plan.push.send) est.reachable.push++;
      else bump(`push_${plan.push.reason}`);
      if (plan.email.send) est.reachable.email++;
      else bump(`email_${plan.email.reason}`);
      if (plan.push.send || plan.email.send) est.reachable.either++;
    }
    if (!page.next) break;
    cursor = page.next;
  }
  return est;
}
