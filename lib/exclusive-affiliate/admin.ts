import "server-only";

import { after } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";

import { isExclusiveAffiliateBasis, rateLabel, type ExclusiveAffiliateBasis } from "./config";
import { notifyMemberOfDecision } from "./notify";
import type { AffiliateStatus, CommissionStatus } from "./server";

/**
 * Admin → Exclusive affiliates (spec B + I). Every caller is an admin route that already passed requireAdminApi; the
 * money and status changes are the database's own functions (0318), audited in financial_audit_log there. Reads are
 * service-role, bounded, and return no payment-provider data.
 */

type Row = Record<string, unknown>;
type Fail = { ok: false; error: string; status: number };
const fail = (error: string, status = 400): Fail => ({ ok: false, error, status });
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0);
const MISSING = (m: string) => /schema cache|does not exist|function public\.xaff|relation/i.test(m);
const UNAVAILABLE = "Run migrations 0317 and 0318 to turn on the Exclusive affiliate programme.";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ADMIN_STATUSES = ["pending", "approved", "rejected", "suspended"] as const;
export const ADMIN_ACTIONS = ["approve", "reject", "suspend", "reactivate"] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];
export const COMMISSION_ACTIONS = ["cancel", "reverse", "clear_review"] as const;
export type CommissionAction = (typeof COMMISSION_ACTIONS)[number];

export interface AdminAffiliateRow {
  userId: string;
  handle: string | null;
  name: string | null;
  avatarUrl: string | null;
  status: AffiliateStatus;
  code: string | null;
  channels: string | null;
  audience: string | null;
  pitch: string | null;
  rejectionReason: string | null;
  suspensionReason: string | null;
  adminNote: string | null;
  rateBp: number | null;
  basis: ExclusiveAffiliateBasis | null;
  fixedCents: number | null;
  applications: number;
  appliedAt: string;
  decidedAt: string | null;
}

export interface AdminSummary {
  applicants: number;
  pending: number;
  approved: number;
  rejected: number;
  suspended: number;
  clicks30d: number;
  referredSubscribers: number;
  conversions: number;
  referredGrossCents: number;
  commissionsCents: number;
  pendingCents: number;
  availableCents: number;
  paidCents: number;
  reversedCents: number;
  debtCents: number;
  openFlags: number;
  retryOpen: number;
  ranking: { userId: string; handle: string | null; conversions: number; commissionsCents: number; grossCents: number }[];
}

const SELECT = "user_id, status, code, promo_channels, audience, pitch, rejection_reason, suspension_reason, admin_note, rate_bp, basis, fixed_cents, applications, applied_at, decided_at";

async function profilesById(ids: string[]): Promise<Map<string, Row>> {
  if (!ids.length) return new Map();
  const { data } = await createAdminClient().from("profiles").select("id, handle, display_name, avatar_url").in("id", ids.slice(0, 200));
  return new Map(((data ?? []) as Row[]).map((p) => [p.id as string, p]));
}

function toRow(r: Row, p: Row | undefined): AdminAffiliateRow {
  return {
    userId: r.user_id as string,
    handle: (p?.handle as string | null) ?? null,
    name: (p?.display_name as string | null) ?? null,
    avatarUrl: (p?.avatar_url as string | null) ?? null,
    status: r.status as AffiliateStatus,
    code: (r.code as string | null) ?? null,
    channels: (r.promo_channels as string | null) ?? null,
    audience: (r.audience as string | null) ?? null,
    pitch: (r.pitch as string | null) ?? null,
    rejectionReason: (r.rejection_reason as string | null) ?? null,
    suspensionReason: (r.suspension_reason as string | null) ?? null,
    adminNote: (r.admin_note as string | null) ?? null,
    rateBp: r.rate_bp == null ? null : num(r.rate_bp),
    basis: isExclusiveAffiliateBasis(r.basis) ? r.basis : null,
    fixedCents: r.fixed_cents == null ? null : num(r.fixed_cents),
    applications: num(r.applications) || 1,
    appliedAt: r.applied_at as string,
    decidedAt: (r.decided_at as string | null) ?? null,
  };
}

/** Applications and affiliates, filtered by status and/or an @handle, pending first then newest. 50 at most. */
export async function listAffiliates(opts: { status?: string | null; q?: string | null }): Promise<{ ok: true; rows: AdminAffiliateRow[]; summary: AdminSummary | null } | Fail> {
  const db = createAdminClient();
  let q = db.from("exclusive_affiliates").select(SELECT);
  if (opts.status && (ADMIN_STATUSES as readonly string[]).includes(opts.status)) q = q.eq("status", opts.status);
  const needle = (opts.q ?? "").trim().replace(/^@/, "").toLowerCase();
  if (needle) {
    if (!/^[a-z0-9_]{1,20}$/.test(needle)) return { ok: true, rows: [], summary: null };
    const { data: hits } = await db.from("profiles").select("id").ilike("handle", `${needle}%`).limit(50);
    const ids = ((hits ?? []) as Row[]).map((h) => h.id as string);
    if (!ids.length) return { ok: true, rows: [], summary: await adminSummary().catch(() => null) };
    q = q.in("user_id", ids);
  }
  const [{ data, error }, summary] = await Promise.all([q.order("applied_at", { ascending: false }).limit(50), adminSummary().catch(() => null)]);
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't load affiliates.", 503);
  const rows = (data ?? []) as Row[];
  const profiles = await profilesById(rows.map((r) => r.user_id as string));
  const order: Record<string, number> = { pending: 0, suspended: 1, approved: 2, rejected: 3 };
  return { ok: true, rows: rows.map((r) => toRow(r, profiles.get(r.user_id as string))).sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9) || b.appliedAt.localeCompare(a.appliedAt)), summary };
}

export async function adminSummary(): Promise<AdminSummary | null> {
  const { data, error } = await createAdminClient().rpc("xaff_admin_summary");
  if (error) return null;
  const s = (data ?? {}) as Row;
  const ranking = (Array.isArray(s.ranking) ? s.ranking : []) as Row[];
  const profiles = await profilesById(ranking.map((r) => r.affiliate_id as string));
  return {
    applicants: num(s.applicants),
    pending: num(s.pending),
    approved: num(s.approved),
    rejected: num(s.rejected),
    suspended: num(s.suspended),
    clicks30d: num(s.clicks_30d),
    referredSubscribers: num(s.referred_subscribers),
    conversions: num(s.conversions),
    referredGrossCents: num(s.referred_gross_cents),
    commissionsCents: num(s.commissions_cents),
    pendingCents: num(s.pending_cents),
    availableCents: num(s.available_cents),
    paidCents: num(s.paid_cents),
    reversedCents: num(s.reversed_cents),
    debtCents: num(s.debt_cents),
    openFlags: num(s.open_flags),
    retryOpen: num(s.retry_open),
    ranking: ranking.map((r) => ({ userId: r.affiliate_id as string, handle: (profiles.get(r.affiliate_id as string)?.handle as string | null) ?? null, conversions: num(r.conversions), commissionsCents: num(r.commissions_cents), grossCents: num(r.gross_cents) })),
  };
}

/** The pending-application count for the dashboard badge; null when it can't be read. */
export async function pendingApplications(): Promise<number | null> {
  const { count, error } = await createAdminClient().from("exclusive_affiliates").select("user_id", { count: "exact", head: true }).eq("status", "pending");
  return error ? null : (count ?? 0);
}

export interface AdminCommission {
  id: string;
  status: CommissionStatus;
  creatorHandle: string | null;
  subscriberHandle: string | null;
  purchaseKind: string;
  linkKind: string;
  months: number;
  priceCents: number;
  buyerFeeCents: number;
  commissionCents: number;
  basisLabel: string;
  underReview: boolean;
  holdReason: string | null;
  reversalReason: string | null;
  clawedCents: number;
  debtCents: number;
  createdAt: string;
  releaseAt: string;
  paidAt: string | null;
  reversedAt: string | null;
  flags: { kind: string; severity: string; resolved: boolean }[];
}

/** One affiliate: the row, their figures, the last 50 commissions with any review flags. */
export async function affiliateDetail(userId: string): Promise<{ ok: true; affiliate: AdminAffiliateRow; summary: Row; commissions: AdminCommission[] } | Fail> {
  if (!UUID_RE.test(userId)) return fail("Invalid member.");
  const db = createAdminClient();
  const [a, s, c] = await Promise.all([
    db.from("exclusive_affiliates").select(SELECT).eq("user_id", userId).maybeSingle(),
    db.rpc("xaff_affiliate_summary", { p_user: userId }),
    db.from("exclusive_affiliate_commissions").select("id, status, creator_id, subscriber_id, purchase_kind, link_kind, months, price_cents, buyer_fee_cents, commission_cents, basis, rate_bp, fixed_cents, under_review, hold_reason, reversal_reason, clawed_cents, debt_cents, created_at, release_at, paid_at, reversed_at").eq("affiliate_id", userId).order("created_at", { ascending: false }).limit(50),
  ]);
  if (a.error) return MISSING(a.error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't load that affiliate.", 503);
  if (!a.data) return fail("Not found.", 404);
  const rows = (c.data ?? []) as Row[];
  const ids = [...new Set([userId, ...rows.flatMap((r) => [r.creator_id as string, r.subscriber_id as string])])];
  const [profiles, flags] = await Promise.all([
    profilesById(ids),
    rows.length ? db.from("exclusive_affiliate_flags").select("commission_id, kind, severity, resolved_at").in("commission_id", rows.map((r) => r.id as string)) : Promise.resolve({ data: [] as Row[] }),
  ]);
  const byCommission = new Map<string, { kind: string; severity: string; resolved: boolean }[]>();
  for (const f of (flags.data ?? []) as Row[]) {
    const list = byCommission.get(f.commission_id as string) ?? [];
    list.push({ kind: f.kind as string, severity: f.severity as string, resolved: !!f.resolved_at });
    byCommission.set(f.commission_id as string, list);
  }
  return {
    ok: true,
    affiliate: toRow(a.data as Row, profiles.get(userId)),
    summary: (s.data ?? {}) as Row,
    commissions: rows.map((r) => ({
      id: r.id as string,
      status: r.status as CommissionStatus,
      creatorHandle: (profiles.get(r.creator_id as string)?.handle as string | null) ?? null,
      subscriberHandle: (profiles.get(r.subscriber_id as string)?.handle as string | null) ?? null,
      purchaseKind: r.purchase_kind as string,
      linkKind: r.link_kind as string,
      months: num(r.months) || 1,
      priceCents: num(r.price_cents),
      buyerFeeCents: num(r.buyer_fee_cents),
      commissionCents: num(r.commission_cents),
      basisLabel: rateLabel({ basis: r.basis as ExclusiveAffiliateBasis, rateBp: num(r.rate_bp), fixedCents: num(r.fixed_cents) }),
      underReview: !!r.under_review,
      holdReason: (r.hold_reason as string | null) ?? null,
      reversalReason: (r.reversal_reason as string | null) ?? null,
      clawedCents: num(r.clawed_cents),
      debtCents: num(r.debt_cents),
      createdAt: r.created_at as string,
      releaseAt: r.release_at as string,
      paidAt: (r.paid_at as string | null) ?? null,
      reversedAt: (r.reversed_at as string | null) ?? null,
      flags: byCommission.get(r.id as string) ?? [],
    })),
  };
}

const DECIDE_ERRORS: Record<string, string> = {
  not_found: "That member hasn't applied.",
  not_allowed: "That change isn't possible from the affiliate's current status.",
  reason_required: "Write a reason — the member sees it.",
  invalid: "Invalid request.",
};

/** approve / reject / suspend / reactivate — the database checks the move and audits it; the member is emailed. */
export async function decideAffiliate(input: { userId: string; action: AdminAction; adminId: string; reason?: string | null; note?: string | null }): Promise<{ ok: true; status: AffiliateStatus; code: string | null; duplicate: boolean } | Fail> {
  if (!UUID_RE.test(input.userId)) return fail("Invalid member.");
  const { data, error } = await createAdminClient().rpc("xaff_admin_decide", { p_user: input.userId, p_action: input.action, p_admin: input.adminId, p_reason: input.reason ?? null, p_note: input.note ?? null });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't save that decision.", 500);
  const r = data as { ok?: boolean; reason?: string; status?: AffiliateStatus; code?: string | null; duplicate?: boolean } | null;
  if (!r?.ok) return fail(DECIDE_ERRORS[r?.reason ?? ""] ?? "Couldn't save that decision.", r?.reason === "not_found" ? 404 : 409);
  if (!r.duplicate) after(() => notifyMemberOfDecision(input.userId, input.action, input.reason ?? null));
  return { ok: true, status: r.status as AffiliateStatus, code: r.code ?? null, duplicate: !!r.duplicate };
}

/** One affiliate's own terms; null clears back to the programme default. */
export async function setAffiliateTerms(input: { userId: string; adminId: string; rateBp: number | null; basis: ExclusiveAffiliateBasis | null; fixedCents: number | null }): Promise<{ ok: true } | Fail> {
  if (!UUID_RE.test(input.userId)) return fail("Invalid member.");
  const { data, error } = await createAdminClient().rpc("xaff_admin_set_terms", { p_user: input.userId, p_rate_bp: input.rateBp, p_basis: input.basis, p_fixed_cents: input.fixedCents, p_admin: input.adminId });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't save those terms.", 500);
  const r = data as { ok?: boolean; reason?: string } | null;
  return r?.ok ? { ok: true } : fail(r?.reason === "not_found" ? "That member hasn't applied." : "Invalid terms.", r?.reason === "not_found" ? 404 : 400);
}

/** cancel (not yet paid in) · reverse (money back; debt if spent) · clear_review (release the hold) — with a note. */
export async function commissionAction(input: { id: string; action: CommissionAction; adminId: string; note: string }): Promise<{ ok: true; result: Row } | Fail> {
  if (!UUID_RE.test(input.id)) return fail("Invalid commission.");
  const { data, error } = await createAdminClient().rpc("xaff_admin_commission", { p_id: input.id, p_action: input.action, p_admin: input.adminId, p_note: input.note });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't apply that.", 500);
  const r = (data ?? {}) as Row;
  if (!r.ok) return fail(r.reason === "not_allowed" ? `Not possible: the commission is ${String(r.status ?? "")}.` : r.reason === "not_found" ? "Not found." : "Invalid request.", r.reason === "not_found" ? 404 : 409);
  return { ok: true, result: r };
}
