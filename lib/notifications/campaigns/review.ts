import "server-only";

import { MAX_ATTEMPTS } from "@/lib/notifications/chat-reminders";
import { recordConfigChangeStrict } from "@/lib/platform/config-audit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  SENDS THAT NEED A HUMAN — review and manual retry (Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Two kinds of ledger row stop the automatic machinery and wait here:
 *
 *   UNVERIFIED — nobody can prove whether the member got it: `stale_unverified` (a run died mid-send and left no
 *   evidence, chat-reminders.ts recoverStaleClaims) and `email_unverified` (Resend did not clearly accept the email,
 *   runner.ts). Resending could be a duplicate, so they are NEVER retried — not automatically, not from here. An
 *   admin marks them reviewed with a note (reason `stale_reviewed`), audited.
 *
 *   PROVEN NOT DELIVERED — every device refused the push (`push_rejected`), or a dead run's delivery log shows only
 *   refusals (`stale_not_delivered`), and the automatic retries are used up. Only these may be retried, one more
 *   attempt, by hand: the row's attempts go to MAX_ATTEMPTS − 1, and the next hourly run's ordinary claim takes it IF
 *   the member is still due for that same occurrence and every rule still passes — so a manual retry can never
 *   send what the rules would now refuse.
 *
 * Rows are identified by their send id only. No member id, address or text leaves this module.
 */

type Db = ReturnType<typeof createAdminClient>;
export const UNVERIFIED_REASONS = ["stale_unverified", "email_unverified"] as const;
export const PROVEN_REASONS = ["push_rejected", "stale_not_delivered"] as const;
const SEND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReviewItem {
  id: string;
  campaign: string;
  channel: "push" | "email";
  reason: string;
  attempts: number;
  kind: "unverified" | "proven_not_delivered";
  claimedAt: string | null;
  updatedAt: string;
}

export async function listForReview(db: Db = createAdminClient(), opts: { campaign?: string; limit?: number } = {}): Promise<{ items: ReviewItem[]; error: boolean }> {
  let q = db
    .from("notification_campaign_sends")
    .select("id, campaign_key, channel, reason, attempts, claimed_at, updated_at")
    .eq("status", "failed")
    .in("reason", [...UNVERIFIED_REASONS, ...PROVEN_REASONS])
    .order("updated_at", { ascending: false })
    .limit(Math.min(opts.limit ?? 100, 200));
  if (opts.campaign) q = q.eq("campaign_key", opts.campaign);
  const { data, error } = await q;
  if (error) return { items: [], error: true };
  const items = ((data ?? []) as { id: string; campaign_key: string; channel: "push" | "email"; reason: string; attempts: number; claimed_at: string | null; updated_at: string }[])
    // a proven failure that still has automatic attempts left is not waiting for anyone
    .filter((r) => (UNVERIFIED_REASONS as readonly string[]).includes(r.reason) || r.attempts >= MAX_ATTEMPTS)
    .map((r) => ({
      id: r.id,
      campaign: r.campaign_key,
      channel: r.channel,
      reason: r.reason,
      attempts: r.attempts,
      kind: (UNVERIFIED_REASONS as readonly string[]).includes(r.reason) ? ("unverified" as const) : ("proven_not_delivered" as const),
      claimedAt: r.claimed_at,
      updatedAt: r.updated_at,
    }));
  return { items, error: false };
}

export type ReviewResult = { ok: true } | { ok: false; status: number; error: string };

/** Mark an UNVERIFIED row reviewed, with the admin's note. It stays failed and is never resent. */
export async function markReviewed(id: unknown, note: unknown, actorId: string, db: Db = createAdminClient(), now = new Date()): Promise<ReviewResult> {
  if (typeof id !== "string" || !SEND_ID.test(id)) return { ok: false, status: 400, error: "Not a send id." };
  const text = typeof note === "string" ? note.trim() : "";
  if (text.length < 3 || text.length > 500) return { ok: false, status: 400, error: "Write a short note (3 to 500 characters) on what you checked." };
  const { data: row, error } = await db.from("notification_campaign_sends").select("id, campaign_key, channel, status, reason, attempts").eq("id", id).maybeSingle();
  const r = row as { id: string; campaign_key: string; channel: string; status: string; reason: string | null; attempts: number } | null;
  if (error) return { ok: false, status: 503, error: "The record could not be read." };
  if (!r) return { ok: false, status: 404, error: "No such record." };
  if (r.status !== "failed" || !(UNVERIFIED_REASONS as readonly (string | null)[]).includes(r.reason)) return { ok: false, status: 409, error: "Only an unverified record can be marked reviewed." };
  const audited = await recordConfigChangeStrict({ actorId, surface: "notification_campaigns", targetId: r.campaign_key, action: "send.review", before: { id: r.id, channel: r.channel, reason: r.reason }, after: { reason: "stale_reviewed", note: text } });
  if (!audited) return { ok: false, status: 503, error: "The review could not be audited, so it was not recorded." };
  const { data: moved } = await db.from("notification_campaign_sends").update({ reason: "stale_reviewed", updated_at: now.toISOString() }).eq("id", id).eq("status", "failed").eq("reason", r.reason!).select("id");
  return ((moved ?? []) as unknown[]).length ? { ok: true } : { ok: false, status: 409, error: "This record changed since you opened it." };
}

/** Allow ONE more attempt for a row PROVEN not delivered whose automatic retries are used up. */
export async function retryProven(id: unknown, actorId: string, db: Db = createAdminClient(), now = new Date()): Promise<ReviewResult> {
  if (typeof id !== "string" || !SEND_ID.test(id)) return { ok: false, status: 400, error: "Not a send id." };
  const { data: row, error } = await db.from("notification_campaign_sends").select("id, campaign_key, channel, status, reason, attempts").eq("id", id).maybeSingle();
  const r = row as { id: string; campaign_key: string; channel: string; status: string; reason: string | null; attempts: number } | null;
  if (error) return { ok: false, status: 503, error: "The record could not be read." };
  if (!r) return { ok: false, status: 404, error: "No such record." };
  if (r.status !== "failed" || !(PROVEN_REASONS as readonly (string | null)[]).includes(r.reason)) {
    return { ok: false, status: 409, error: "Only a record proven NOT delivered can be retried. An unverified one may already have arrived." };
  }
  if (r.attempts < MAX_ATTEMPTS) return { ok: false, status: 409, error: "This record still has automatic retries left." };
  const audited = await recordConfigChangeStrict({ actorId, surface: "notification_campaigns", targetId: r.campaign_key, action: "send.retry", before: { id: r.id, channel: r.channel, reason: r.reason, attempts: r.attempts }, after: { attempts: MAX_ATTEMPTS - 1, reason: "manual_retry" } });
  if (!audited) return { ok: false, status: 503, error: "The retry could not be audited, so it was not allowed." };
  const { data: moved } = await db
    .from("notification_campaign_sends")
    .update({ attempts: MAX_ATTEMPTS - 1, reason: "manual_retry", updated_at: now.toISOString() })
    .eq("id", id)
    .eq("status", "failed")
    .eq("attempts", r.attempts)
    .select("id");
  return ((moved ?? []) as unknown[]).length ? { ok: true } : { ok: false, status: 409, error: "This record changed since you opened it." };
}
