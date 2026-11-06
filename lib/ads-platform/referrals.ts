import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { SITE_URL } from "@/lib/site";

import { commissionCents, type ReferralSummary } from "./referral-rules";

export { commissionCents };

/**
 * The creator referral programme for advertisers (owner, 2026-11-06; migration 0325). A creator shares a link, a business
 * that has never paid for an ad signs up through it, and for 90 days the creator earns a share of what that business really
 * pays. The database decides every rule: the commission is written from the verified payment row
 * (`ad_referral_on_attempt`), held, then paid into the existing SUB balance (`ad_referral_release`) and withdrawn the
 * existing way. A free trial makes no payment row, so it can never earn one.
 */
export function referralLink(code: string): string {
  return `${SITE_URL}/advertise?ref=${encodeURIComponent(code)}`;
}

/** The Creator Lounge card. Null on a database without 0325 or with the programme switched off: the card simply isn't there. */
export async function loadReferralSummary(db: SupabaseClient, userId: string): Promise<ReferralSummary | null> {
  try {
    const { data: s, error: se } = await db.from("ad_platform_settings").select("referral_enabled, referral_commission_bp, referral_window_days, referral_hold_days").limit(1).maybeSingle();
    if (se || !s?.referral_enabled) return null;
    const [code, sum] = await Promise.all([db.rpc("ad_referral_code_for", { p_user: userId }), db.rpc("ad_referral_summary", { p_user: userId })]);
    if (code.error || sum.error || typeof code.data !== "string") return null;
    const v = sum.data as { referred?: number; spend_minor?: number; pending_minor?: number; paid_minor?: number };
    return {
      code: code.data,
      link: referralLink(code.data),
      ratePercent: Number(s.referral_commission_bp) / 100,
      windowDays: Number(s.referral_window_days),
      holdDays: Number(s.referral_hold_days),
      referred: Number(v.referred ?? 0),
      spendCents: Number(v.spend_minor ?? 0),
      pendingCents: Number(v.pending_minor ?? 0),
      paidCents: Number(v.paid_minor ?? 0),
    };
  } catch {
    return null;
  }
}

/** Attach a referral at submit. Best effort: a bad or stale code never stands in the way of an advertiser's campaign. */
export async function attachReferral(db: SupabaseClient, advertiserUserId: string, code: unknown): Promise<void> {
  if (typeof code !== "string" || !code.trim()) return;
  const { error } = await db.rpc("ad_referral_attach", { p_advertiser: advertiserUserId, p_code: code.trim().slice(0, 16) });
  if (error) console.warn("[ads-platform] referral not attached", { error: error.message.slice(0, 160) });
}
