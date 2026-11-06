/**
 * The commission rule, mirrored from `ad_referral_on_attempt` (migration 0325) so the page can explain it and a test can pin
 * both. Pure. USD cents, rounded DOWN, on what was really paid. The free trial credit is never part of `paidCents`.
 */
export function commissionCents(paidCents: number, rateBp: number): number {
  if (!Number.isFinite(paidCents) || !Number.isFinite(rateBp) || paidCents <= 0 || rateBp <= 0) return 0;
  return Math.floor((Math.floor(paidCents) * Math.floor(rateBp)) / 10_000);
}

export interface ReferralSummary {
  code: string;
  link: string;
  ratePercent: number;
  windowDays: number;
  holdDays: number;
  referred: number;
  spendCents: number;
  pendingCents: number;
  paidCents: number;
}

export const AD_REF_STORE = "frenz.ad.ref.v1";

/** A code from `?ref=`, or null. Same shape the database accepts. */
export function cleanRefCode(raw: string | null | undefined): string | null {
  const c = (raw ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{6,16}$/.test(c) ? c : null;
}
