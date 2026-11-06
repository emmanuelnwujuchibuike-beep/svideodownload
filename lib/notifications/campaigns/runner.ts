import "server-only";

import { emailMember } from "@/lib/email/member-email";
import { candidatePage, channelInputs, readMembers, type MemberFacts } from "@/lib/notifications/campaigns/audience";
import { clickPath } from "@/lib/notifications/campaigns/click";
import { isCustom, sendsNow, toCampaignDef, type CampaignRow } from "@/lib/notifications/campaigns/custom";
import { campaignAllowedToday, localDayStartUtc, readEngagementToday, readEngagementTodayMany } from "@/lib/notifications/campaigns/daily-cap";
import { campaignByKey, CAMPAIGNS, type CampaignChannel, type CampaignDef } from "@/lib/notifications/campaigns/registry";
import { evaluateCampaign, inLocalWindow, planChannels, type ChannelSkip } from "@/lib/notifications/campaigns/segments";
import { CHAT_REMINDER_KEY, claim, finish, MAX_ATTEMPTS, pushOutcome, recordSkip, recoverStaleClaims, type LedgerKey } from "@/lib/notifications/chat-reminders";
import { sendSmartPush } from "@/lib/notifications/smart-delivery";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE MARKETING CAMPAIGN SENDER (Smart Notification Engine, Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Clocked by the EXISTING hourly run (app/api/cron/streak-reminders/route.ts) — no new schedule, queue or service.
 * Off until an admin activates a campaign: one read of the ACTIVE `notification_campaigns` rows, and nothing else
 * happens when there are none (a database from before 0322, or any read error, is the same as none).
 *
 * Per active campaign, per run:
 *   1. stuck 'sending' rows from a dead run are settled from evidence (recoverStaleClaims, tag `campaign:<key>`)
 *   2. members are read one bounded page at a time, from a start point that moves every hour (so a run that stops at
 *      its bound does not re-read the same front of the table next hour), and decided by segments.ts — the age,
 *      suspension and trigger rules of the code-declared campaigns, unchanged
 *   3. only inside the member's own local window (10:00–20:00 unless the admin set another)
 *   4. the shared daily cap (daily-cap.ts) — streaks first, one engagement nudge per local day
 *   5. each channel planned on its own facts (push never suppresses email), claimed in the ledger by its unique key
 *   6. 🔴 RECHECKED after the claim, right before sending: the member's facts, the trigger, the window, their channel
 *      choices and consent, the daily cap, AND any other campaign another run has in flight for them today
 *   7. push through the Attention Engine at LOW priority (quiet hours, Do Not Disturb, the burst cap all hold it);
 *      email through emailMember (the marketing answer D1, confirmed adults D2, the unsubscribe link)
 *
 * No blind email retry: an email whose result is not a clear acceptance is recorded 'failed' (reason
 * `email_unverified`) with its attempts at the ceiling — never resent automatically, because Resend may have
 * accepted it. An admin reviews it (review.ts). Only a push that every device REFUSED is retried by a later run.
 */

type Db = ReturnType<typeof createAdminClient>;

/** Members read per campaign per run — bounded; a run that reaches it says so (`truncated`). */
export const MAX_MEMBERS_PER_RUN = 1000;
/** Members sent to at once inside one campaign (each its own ledger row). */
const SEND_CONCURRENCY = 8;
/** Active campaigns read per run. */
const MAX_CAMPAIGNS = 25;
const SOCIAL_KEYS = new Set((CAMPAIGNS as readonly CampaignDef[]).filter((c) => c.audience === "social").map((c) => c.key));
const ROW_COLUMNS = "key, status, channels, content, segment, local_window_start, local_window_end, activated_at, created_at, updated_at";

export interface CampaignRun {
  key: string;
  scanned: number;
  due: number;
  sent: Record<CampaignChannel, number>;
  failed: Record<CampaignChannel, number>;
  skipped: Record<string, number>;
  truncated: boolean;
  recovered: { reconciled: number; reopened: number; retained: number };
}

export interface CampaignsRun {
  /** active campaigns found (the chat reminder has its own runner and is not counted) */
  active: number;
  campaigns: CampaignRun[];
  truncated: boolean;
  ms: number;
}

/** The push tag a campaign send uses — and the key recoverStaleClaims finds its delivery-log evidence by. */
export const campaignTag = (key: string) => `campaign:${key}`;

/**
 * Where this hour's scan starts: a point in the id space that moves every hour, so consecutive bounded runs cover
 * different members. Deterministic (a function of the hour), so it is tested.
 */
export function rotatingStart(now: Date, key: string): string {
  let h = Math.floor(now.getTime() / 3_600_000) >>> 0;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  return `${h.toString(16).padStart(8, "0")}-0000-0000-0000-000000000000`;
}

/** The engine's definition for an active row — a code-declared marketing campaign, or one an admin created. */
export function defForRow(row: CampaignRow, now: Date): CampaignDef | null {
  if (row.key === CHAT_REMINDER_KEY || SOCIAL_KEYS.has(row.key)) return null;
  const builtin = campaignByKey(row.key);
  if (builtin) {
    if (builtin.audience !== "marketing") return null;
    const chosen = Array.isArray(row.channels) ? builtin.channels.filter((c) => row.channels!.includes(c)) : [...builtin.channels];
    return chosen.length ? { ...builtin, channels: chosen } : null;
  }
  if (!sendsNow(row, now)) return null; // before its start, after its end
  return toCampaignDef(row);
}

export async function activeCampaignRows(db: Db): Promise<CampaignRow[]> {
  const { data, error } = await db.from("notification_campaigns").select(ROW_COLUMNS).eq("status", "active").order("key", { ascending: true }).limit(MAX_CAMPAIGNS);
  return error ? [] : ((data ?? []) as CampaignRow[]);
}

/** Another marketing campaign claimed or sent to this member today (by a concurrent or earlier run). */
async function otherCampaignToday(db: Db, userId: string, key: string, since: string): Promise<boolean> {
  const { data, error } = await db.from("notification_campaign_sends").select("campaign_key").eq("user_id", userId).neq("campaign_key", key).in("status", ["sending", "sent"]).gte("claimed_at", since).limit(20);
  if (error) return true; // fail closed
  return ((data ?? []) as { campaign_key: string }[]).some((r) => !SOCIAL_KEYS.has(r.campaign_key));
}

/** An email whose result is not a clear acceptance: kept for an admin, never resent automatically. */
async function finishUnverifiedEmail(db: Db, id: string, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.from("notification_campaign_sends").update({ status: "failed", reason: "email_unverified", attempts: MAX_ATTEMPTS, updated_at: at }).eq("id", id).eq("status", "sending");
}

function emailImage(row: CampaignRow): { src: string; alt: string } | undefined {
  return isCustom(row.content) && row.content.email.image ? row.content.email.image : undefined;
}

async function runOne(db: Db, row: CampaignRow, def: CampaignDef, now: Date, deadline: number): Promise<CampaignRun> {
  const out: CampaignRun = { key: def.key, scanned: 0, due: 0, sent: { push: 0, email: 0 }, failed: { push: 0, email: 0 }, skipped: {}, truncated: false, recovered: { reconciled: 0, reopened: 0, retained: 0 } };
  const skip = (r: string) => (out.skipped[r] = (out.skipped[r] ?? 0) + 1);
  /*
    🔴 07:00–22:00, the member's own time (owner, 2026-11-05: "make everybody receive it now" … "none must be midnight
    or late night in Nigeria Lagos time"). The stored windows were the 0322 defaults (10–20), so every run after 20:00 in
    Lagos skipped everyone. Every campaign now sends 07:00–22:00 — never late night, never midnight.
  */
  const windowStart = 7;
  const windowEnd = 22;
  void row.local_window_start;
  const usage = def.trigger.type === "feature_segment";

  out.recovered = await recoverStaleClaims(db, def.key, now, 50, () => campaignTag(def.key)).catch(() => out.recovered);

  const start = rotatingStart(now, def.key);
  let cursor: string | null = start;
  let wrapped = false;
  scan: for (;;) {
    if (Date.now() > deadline || out.scanned >= MAX_MEMBERS_PER_RUN) {
      out.truncated = true;
      break;
    }
    const page = await candidatePage(db, def.trigger, now, cursor);
    if (page.error) {
      skip("page_unreadable");
      break;
    }
    // after wrapping round to the beginning, stop where this hour's scan began
    let ids = page.ids;
    let reachedStart = false;
    if (wrapped) {
      const before = ids.filter((id) => id <= start);
      reachedStart = before.length < ids.length;
      ids = before;
    }
    const facts = await readMembers(db, ids, { usage });
    if (!facts) {
      skip("page_unreadable");
      break;
    }

    // decide the page, then read the daily cap for the members who are due — one batched read
    const due: { f: MemberFacts; anchor: string }[] = [];
    for (const id of ids) {
      const f = facts.get(id);
      if (!f) continue;
      out.scanned++;
      if (usage && f.usageUnknown) {
        skip("usage_unreadable");
        continue;
      }
      const e = evaluateCampaign(def, f.snapshot, now);
      if (!e.due) {
        skip(e.reason);
        continue;
      }
      if (def.localWindow && !inLocalWindow(now, f.snapshot.timezone, windowStart, windowEnd)) {
        skip("outside_local_window");
        continue;
      }
      due.push({ f, anchor: e.anchor });
    }
    const caps = await readEngagementTodayMany(db, due.map((d) => ({ userId: d.f.snapshot.userId, tz: d.f.snapshot.timezone })), now, def.key);

    /*
      🔴 8 MEMBERS AT A TIME, NOT ONE BY ONE (owner, 2026-11-05: "I didn't receive any marketing email or push"). Each
      member is ~6 round trips plus the send, so one at a time reached ~30 members in the 20 s run. Different members never
      share a ledger row (the claim is unique per member and occurrence), so a batch cannot double-send.
    */
    const one = async ({ f, anchor }: { f: MemberFacts; anchor: string }): Promise<void> => {
      const userId = f.snapshot.userId;
      const cap = campaignAllowedToday(caps.get(userId) ?? { campaignsSent: 1, streakPushes: 1, streakDue: true }, def.key);
      if (!cap.allowed) {
        skip(cap.reason);
        return;
      }
      out.due++;

      const plan = planChannels(def, channelInputs(def, f));
      const claimed: { channel: CampaignChannel; id: string; retry: boolean }[] = [];
      for (const channel of def.channels) {
        const key: LedgerKey = { campaign_key: def.key, user_id: userId, channel, ref: "", anchor };
        const p = plan[channel];
        if (!p.send) {
          await recordSkip(db, key, (p as { reason: ChannelSkip }).reason, now);
          skip(`${channel}_${(p as { reason: ChannelSkip }).reason}`);
          continue;
        }
        const won = await claim(db, key, now);
        if (won) claimed.push({ channel, ...won });
        else skip(`${channel}_already_handled`);
      }
      if (!claimed.length) return;

      // 🔴 recheck immediately before delivery, from fresh reads
      const fresh = (await readMembers(db, [userId], { usage }))?.get(userId) ?? null;
      const tz = fresh?.snapshot.timezone ?? null;
      const since = localDayStartUtc(now, tz).toISOString();
      const again = fresh ? evaluateCampaign(def, fresh.snapshot, now) : null;
      const capNow = fresh ? campaignAllowedToday(await readEngagementToday(db, userId, now, tz, def.key), def.key) : null;
      const reason = !fresh
        ? "recheck_unreadable"
        : !again!.due
          ? `recheck_${again!.reason}`
          : again!.anchor !== anchor
            ? "recheck_new_occurrence"
            : def.localWindow && !inLocalWindow(now, tz, windowStart, windowEnd)
              ? "recheck_outside_window"
              : !capNow!.allowed
                ? `recheck_${(capNow as { reason: string }).reason}`
                : (await otherCampaignToday(db, userId, def.key, since))
                  ? "cap_race"
                  : null;
      if (reason) {
        for (const k of claimed) await finish(db, k.id, "skipped", reason, now);
        skip(reason);
        return;
      }
      const plan2 = planChannels(def, channelInputs(def, fresh!));

      await Promise.all(
        claimed.map(async (k) => {
          const p2 = plan2[k.channel];
          if (!p2.send) {
            const r = `recheck_${(p2 as { reason: ChannelSkip }).reason}`;
            await finish(db, k.id, "skipped", r, now);
            skip(`${k.channel}_${r}`);
            return;
          }
          if (k.channel === "push") {
            const o = await sendSmartPush(
              userId,
              { title: def.copy.push.title, body: def.copy.push.body, url: def.copy.push.url, tag: campaignTag(def.key) },
              def.priority,
              "system",
              // a retried push must not write a second Notification Center row
              k.retry ? "already-recorded" : { type: def.notificationType },
            ).catch(() => null);
            const r = pushOutcome(o);
            await finish(db, k.id, r.status, r.reason, now);
            if (r.status === "sent") out.sent.push++;
            else if (r.status === "failed") out.failed.push++;
            else skip(`push_${r.reason}`);
            return;
          }
          const e = def.copy.email;
          const o = await emailMember(
            userId,
            { subject: e.subject, heading: e.heading, intro: e.intro, ctaLabel: e.ctaLabel, ctaPath: clickPath(k.id) ?? e.ctaPath, image: emailImage(row), settingsPath: "/account/notifications" },
            def.emailKind,
          ).catch(() => "failed" as const);
          if (o === "sent") {
            await finish(db, k.id, "sent", null, now);
            out.sent.email++;
          } else if (o === "skipped") {
            await finish(db, k.id, "skipped", "email_skipped", now);
            skip("email_email_skipped");
          } else {
            await finishUnverifiedEmail(db, k.id, now);
            out.failed.email++;
          }
        }),
      );
    };
    for (let i = 0; i < due.length; i += SEND_CONCURRENCY) {
      if (Date.now() > deadline) {
        out.truncated = true;
        break scan;
      }
      await Promise.all(due.slice(i, i + SEND_CONCURRENCY).map((d) => one(d).catch(() => undefined)));
    }

    if (reachedStart) break;
    if (!page.next) {
      if (wrapped) break;
      wrapped = true;
      cursor = null;
      continue;
    }
    cursor = page.next;
  }
  return out;
}

export async function runCampaigns(opts: { now?: Date; budgetMs?: number; db?: Db } = {}): Promise<CampaignsRun> {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const deadline = started + (opts.budgetMs ?? 20_000);
  const db = opts.db ?? createAdminClient();
  const out: CampaignsRun = { active: 0, campaigns: [], truncated: false, ms: 0 };
  /*
    🔴 EVERY CAMPAIGN GETS ITS OWN SHARE OF THE RUN, AND THE FIRST ONE ROTATES (owner, 2026-11-05). They used to run in
    key order on ONE shared deadline: the first campaign with members due used the whole run and the rest never sent —
    in its whole history only come_back_10d had sent anything. Now the order starts at a different campaign each hour
    and each one may use at most its fair part of what is left (an unused share passes on to the next).
  */
  const all = await activeCampaignRows(db);
  const shift = all.length ? Math.floor(now.getTime() / 3_600_000) % all.length : 0;
  const rows = [...all.slice(shift), ...all.slice(0, shift)];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const def = defForRow(row, now);
    if (!def) continue;
    out.active++;
    if (Date.now() > deadline) {
      out.truncated = true;
      break;
    }
    const share = Math.max(1_500, (deadline - Date.now()) / (rows.length - i));
    // one campaign's failure never stops the next
    const r = await runOne(db, row, def, now, Math.min(deadline, Date.now() + share)).catch(() => null);
    if (r) {
      out.campaigns.push(r);
      if (r.truncated) out.truncated = true;
    }
  }
  return { ...out, ms: Date.now() - started };
}
