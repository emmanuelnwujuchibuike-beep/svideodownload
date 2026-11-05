import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

/**
 * What the engagement engine did, from its own ledger (`notification_campaign_sends`, 0322) — Phase 3,
 * 2026-11-03. For the admin view that comes in Phase 4; nothing calls it from a page yet.
 *
 * AGGREGATES ONLY: counts per campaign × channel × status, the reasons behind skips and failures, retries
 * (attempts beyond the first), clicks and the click rate of what was sent. No member id, address, conversation
 * or text leaves this function — the rows it reads hold none of the last three anyway. Server-only (service
 * role); the table has RLS on and no policy, so no browser can read a single row of it.
 *
 * Push delivery per DEVICE stays where it always was (`push_delivery_log`, the admin push monitor); this is the
 * per-campaign, per-channel view on top of it.
 */

type Db = ReturnType<typeof createAdminClient>;
type Status = "pending" | "sending" | "sent" | "skipped" | "failed";

export interface DeliveryLine {
  campaign: string;
  channel: "push" | "email";
  counts: Record<Status, number>;
  /** skip / failure reasons → how many */
  reasons: Record<string, number>;
  /** attempts beyond the first, summed (a row sent on its 2nd try adds 1) */
  retries: number;
  clicked: number;
  /** clicked / sent, 0 when nothing was sent */
  clickRate: number;
  firstAt: string | null;
  lastAt: string | null;
}

export interface DeliveryReport {
  since: string;
  lines: DeliveryLine[];
  /** the read stopped at its cap (or a page failed) — the numbers are a lower bound */
  partial: boolean;
}

interface Row {
  campaign_key: string;
  channel: "push" | "email";
  status: Status;
  reason: string | null;
  attempts: number | null;
  clicked_at: string | null;
  created_at: string;
}

/** Pure: fold ledger rows into report lines. */
export function summarise(rows: readonly Row[]): DeliveryLine[] {
  const by = new Map<string, DeliveryLine>();
  for (const r of rows) {
    const k = `${r.campaign_key}|${r.channel}`;
    let l = by.get(k);
    if (!l) {
      l = { campaign: r.campaign_key, channel: r.channel, counts: { pending: 0, sending: 0, sent: 0, skipped: 0, failed: 0 }, reasons: {}, retries: 0, clicked: 0, clickRate: 0, firstAt: null, lastAt: null };
      by.set(k, l);
    }
    l.counts[r.status] = (l.counts[r.status] ?? 0) + 1;
    if (r.reason && (r.status === "skipped" || r.status === "failed")) l.reasons[r.reason] = (l.reasons[r.reason] ?? 0) + 1;
    l.retries += Math.max(0, (r.attempts ?? 0) - 1);
    if (r.clicked_at) l.clicked++;
    if (!l.firstAt || r.created_at < l.firstAt) l.firstAt = r.created_at;
    if (!l.lastAt || r.created_at > l.lastAt) l.lastAt = r.created_at;
  }
  for (const l of by.values()) l.clickRate = l.counts.sent ? Math.round((l.clicked / l.counts.sent) * 1000) / 1000 : 0;
  return [...by.values()].sort((a, b) => a.campaign.localeCompare(b.campaign) || a.channel.localeCompare(b.channel));
}

export async function campaignDeliveryReport(opts: { since: Date; campaign?: string; db?: Db; cap?: number }): Promise<DeliveryReport> {
  const db = opts.db ?? createAdminClient();
  const since = opts.since.toISOString();
  const { rows, capped, error } = await paginatedSelect<Row>((from, to) => {
    let q = db.from("notification_campaign_sends").select("campaign_key, channel, status, reason, attempts, clicked_at, created_at").gte("created_at", since);
    if (opts.campaign) q = q.eq("campaign_key", opts.campaign);
    return q.order("created_at", { ascending: true }).range(from, to);
  }, opts.cap ?? 50_000);
  return { since, lines: summarise(rows), partial: capped || !!error };
}
