import "server-only";

import { after } from "next/server";

import { getLandingSettings } from "@/lib/landing/settings";
import { HANDLE_RE, profilePath } from "@/lib/social/profile-url";
import { SITE_URL } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

import { normalizeExclusiveAffiliateConfig, rateLabel, type ExclusiveAffiliateBasis, type ExclusiveAffiliateConfig } from "./config";
import { creatorLinkPath, isClickId, isXaffCode, ownLinkPath } from "./link";
import { notifyAdminsOfApplication } from "./notify";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  EXCLUSIVE AFFILIATE PROGRAMME — the member side (owner spec + D1–D7, 2026-11-01)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Every rule that touches money or attribution lives in the database (0318): this file only calls those functions
 * with the SESSION user's id (never an id from the browser) and shapes the answers.
 *
 *   apply                xaff_apply           one row per member: pending / approved / rejected / suspended
 *   a click              xaff_record_click    /x/<code>[/<handle>] — never before approval, never for a creator who
 *                                             did not opt in; attributed at once when the visitor is signed in
 *   claim before checkout xaff_attribute      the click ids from the cookie and the URL, BEFORE the payment opens
 *   commission           trigger on sub_purchases (settle / reverse / restore) — nothing here creates one
 *   pending -> paid      xaff_release         the 10-minute sweep, and for the affiliate before their dashboard
 *
 * Separate from the AI affiliate programme (lib/rewards/affiliate-*.ts, affiliate_accounts): nothing is shared.
 */

type Row = Record<string, unknown>;
const MISSING = (m: string) => /schema cache|does not exist|function public\.xaff|relation/i.test(m);
const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0);
export type Fail = { ok: false; error: string; status: number; reason?: string };
const fail = (error: string, status = 400, reason?: string): Fail => ({ ok: false, error, status, reason });
const UNAVAILABLE = "The Exclusive affiliate programme arrives with the next update.";

export type AffiliateStatus = "pending" | "approved" | "rejected" | "suspended";

export async function xaffConfig(): Promise<ExclusiveAffiliateConfig> {
  return normalizeExclusiveAffiliateConfig((await getLandingSettings()).frenzRewards.exclusiveAffiliate);
}

export interface MyAffiliate {
  status: AffiliateStatus;
  code: string | null;
  rejectionReason: string | null;
  suspensionReason: string | null;
  appliedAt: string;
  approvedAt: string | null;
  applications: number;
  terms: { basis: ExclusiveAffiliateBasis; rateBp: number; fixedCents: number; label: string };
  links: { own: string | null };
}

/** The member's own programme row with the terms that apply to them (their override, else the default). */
export async function myAffiliate(userId: string): Promise<{ ok: true; affiliate: MyAffiliate | null; config: ExclusiveAffiliateConfig } | Fail> {
  const db = createAdminClient();
  const [cfg, r] = await Promise.all([xaffConfig(), db.from("exclusive_affiliates").select("status, code, rejection_reason, suspension_reason, applied_at, approved_at, applications, rate_bp, basis, fixed_cents").eq("user_id", userId).maybeSingle()]);
  if (r.error) return MISSING(r.error.message) ? fail(UNAVAILABLE, 503, "unavailable") : fail("Couldn't load the affiliate programme.", 503);
  const a = r.data as Row | null;
  if (!a) return { ok: true, affiliate: null, config: cfg };
  const basis = ((a.basis as ExclusiveAffiliateBasis | null) ?? cfg.basis) as ExclusiveAffiliateBasis;
  const terms = { basis, rateBp: a.rate_bp == null ? cfg.rateBp : num(a.rate_bp), fixedCents: a.fixed_cents == null ? cfg.fixedCents : num(a.fixed_cents) };
  const code = (a.code as string | null) ?? null;
  const status = a.status as AffiliateStatus;
  return {
    ok: true,
    config: cfg,
    affiliate: {
      status,
      code: status === "approved" ? code : null,
      rejectionReason: status === "rejected" ? ((a.rejection_reason as string | null) ?? null) : null,
      suspensionReason: status === "suspended" ? ((a.suspension_reason as string | null) ?? null) : null,
      appliedAt: a.applied_at as string,
      approvedAt: (a.approved_at as string | null) ?? null,
      applications: num(a.applications),
      terms: { ...terms, label: rateLabel(terms) },
      links: { own: status === "approved" && code ? `${SITE_URL}${ownLinkPath(code)}` : null },
    },
  };
}

/** A member applies (D6: anyone not suspended). The admins are emailed after the response. */
export async function applyForAffiliate(userId: string, input: { channels: string; audience?: string | null; pitch?: string | null }): Promise<{ ok: true; status: "pending" } | Fail> {
  const cfg = await xaffConfig();
  if (!cfg.enabled) return fail("The Exclusive affiliate programme isn't taking applications right now.", 409, "off");
  const { data, error } = await createAdminClient().rpc("xaff_apply", { p_user: userId, p_channels: input.channels, p_audience: input.audience ?? null, p_pitch: input.pitch ?? null });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503, "unavailable") : fail("Couldn't send your application. Try again.", 500);
  const r = data as { ok?: boolean; reason?: string } | null;
  if (!r?.ok) {
    const msg: Record<string, string> = {
      pending: "Your application is already being reviewed.",
      approved: "You're already an Exclusive affiliate.",
      suspended: "Your affiliate account is suspended. Contact support.",
      suspended_account: "Your account can't apply right now. Contact support.",
      invalid: "Tell us where you'll share your links.",
    };
    return fail(msg[r?.reason ?? ""] ?? "Couldn't send your application.", 409, r?.reason);
  }
  after(() => notifyAdminsOfApplication(userId).catch(() => undefined));
  return { ok: true, status: "pending" };
}

export interface AffiliateSummary {
  clicks: number;
  referredSubscribers: number;
  conversions: number;
  generatedCents: number;
  pendingCents: number;
  availableCents: number;
  paidCents: number;
  reversedCents: number;
  nextReleaseAt: string | null;
}

/** The affiliate's figures. Matured commissions are released (and paid into the SUB balance) first — fail open. */
export async function affiliateSummary(userId: string): Promise<{ ok: true; summary: AffiliateSummary } | Fail> {
  const db = createAdminClient();
  const rel = await db.rpc("xaff_release", { p_affiliate: userId, p_limit: 200 });
  if (rel.error && !MISSING(rel.error.message)) console.warn("[xaff] release before summary failed", { error: rel.error.message.slice(0, 160) });
  const { data, error } = await db.rpc("xaff_affiliate_summary", { p_user: userId });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503, "unavailable") : fail("Couldn't load your figures.", 503);
  const s = (data ?? {}) as Row;
  return {
    ok: true,
    summary: {
      clicks: num(s.clicks),
      referredSubscribers: num(s.referred_subscribers),
      conversions: num(s.conversions),
      generatedCents: num(s.generated_cents),
      pendingCents: num(s.pending_cents),
      availableCents: num(s.available_cents),
      paidCents: num(s.paid_cents),
      reversedCents: num(s.reversed_cents),
      nextReleaseAt: (s.next_release_at as string | null) ?? null,
    },
  };
}

export type CommissionStatus = "pending" | "available" | "paid" | "reversed" | "cancelled";
export interface CommissionItem {
  id: string;
  status: CommissionStatus;
  creator: { handle: string | null; name: string | null };
  ownLink: boolean;
  purchaseKind: "first" | "subsequent";
  months: number;
  priceCents: number;
  commissionCents: number;
  basisLabel: string;
  createdAt: string;
  releaseAt: string;
  paidAt: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  holdReason: string | null;
}
export const HISTORY_PAGE = 20;

const encodeCursor = (at: string, id: string) => Buffer.from(`${at}|${id}`).toString("base64url");
function decodeCursor(c: string | null | undefined): { at: string; id: string } | null | "invalid" {
  if (!c) return null;
  try {
    const [at, id] = Buffer.from(c, "base64url").toString("utf8").split("|");
    if (!at || !id || Number.isNaN(Date.parse(at)) || !isClickId(id)) return "invalid";
    return { at, id };
  } catch {
    return "invalid";
  }
}

/**
 * The affiliate's own commission history, newest first, keyset-paged. Never names the SUBSCRIBER: who subscribes to
 * which creator is private — the affiliate sees the creator, the amounts and the state.
 */
export async function commissionHistory(userId: string, cursor?: string | null): Promise<{ ok: true; items: CommissionItem[]; next: string | null } | Fail> {
  const c = decodeCursor(cursor);
  if (c === "invalid") return fail("Bad cursor.");
  const db = createAdminClient();
  let q = db
    .from("exclusive_affiliate_commissions")
    .select("id, status, creator_id, link_kind, purchase_kind, months, price_cents, commission_cents, basis, rate_bp, fixed_cents, created_at, release_at, paid_at, reversed_at, reversal_reason, hold_reason")
    .eq("affiliate_id", userId);
  if (c) q = q.or(`created_at.lt."${c.at}",and(created_at.eq."${c.at}",id.lt.${c.id})`);
  const { data, error } = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_PAGE + 1);
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't load your history.", 503);
  const rows = (data ?? []) as Row[];
  const page = rows.slice(0, HISTORY_PAGE);
  const ids = [...new Set(page.map((r) => r.creator_id as string))];
  const profiles = ids.length ? await db.from("profiles").select("id, handle, display_name").in("id", ids) : { data: [] as Row[] };
  const byId = new Map(((profiles.data ?? []) as Row[]).map((p) => [p.id as string, p]));
  const last = page[page.length - 1];
  return {
    ok: true,
    items: page.map((r) => {
      const p = byId.get(r.creator_id as string);
      const basis = r.basis as ExclusiveAffiliateBasis;
      return {
        id: r.id as string,
        status: r.status as CommissionStatus,
        creator: { handle: (p?.handle as string | null) ?? null, name: (p?.display_name as string | null) ?? null },
        ownLink: r.link_kind === "own",
        purchaseKind: r.purchase_kind as "first" | "subsequent",
        months: num(r.months) || 1,
        priceCents: num(r.price_cents),
        commissionCents: num(r.commission_cents),
        basisLabel: rateLabel({ basis, rateBp: num(r.rate_bp), fixedCents: num(r.fixed_cents) }),
        createdAt: r.created_at as string,
        releaseAt: r.release_at as string,
        paidAt: (r.paid_at as string | null) ?? null,
        reversedAt: (r.reversed_at as string | null) ?? null,
        reversalReason: (r.reversal_reason as string | null) ?? null,
        holdReason: (r.hold_reason as string | null) ?? null,
      };
    }),
    next: rows.length > HISTORY_PAGE && last ? encodeCursor(last.created_at as string, last.id as string) : null,
  };
}

/** A link for another creator's Exclusive: the affiliate must be approved and the creator must have opted in (D1). */
export async function creatorLinkFor(userId: string, rawHandle: string): Promise<{ ok: true; url: string; creator: { handle: string; name: string | null } } | Fail> {
  const handle = rawHandle.trim().replace(/^@/, "").toLowerCase();
  if (!HANDLE_RE.test(handle)) return fail("Enter a creator's @handle.");
  const db = createAdminClient();
  const [me, creatorR] = await Promise.all([
    db.from("exclusive_affiliates").select("status, code").eq("user_id", userId).maybeSingle(),
    db.from("profiles").select("id, handle, display_name, is_suspended, is_hidden").eq("handle", handle).maybeSingle(),
  ]);
  if (me.error) return MISSING(me.error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't make that link.", 503);
  const a = me.data as Row | null;
  if (!a || a.status !== "approved" || !isXaffCode(a.code)) return fail("Only approved affiliates can make links.", 403);
  const creator = creatorR.data as Row | null;
  if (!creator || creator.is_suspended || creator.is_hidden) return fail("We couldn't find that creator.", 404);
  if (creator.id === userId) return { ok: true, url: `${SITE_URL}${ownLinkPath(a.code)}`, creator: { handle, name: (creator.display_name as string | null) ?? null } };
  const opt = await db.from("exclusive_affiliate_creator_optins").select("opted_in").eq("creator_id", creator.id as string).maybeSingle();
  if (!(opt.data as Row | null)?.opted_in) return fail(`@${handle} hasn't opened their Exclusive to affiliates.`, 409, "not_opted_in");
  return { ok: true, url: `${SITE_URL}${creatorLinkPath(a.code, handle)}`, creator: { handle, name: (creator.display_name as string | null) ?? null } };
}

/** Whether the creator lets other affiliates promote their Exclusive (D1). Off until they turn it on. */
export async function creatorOptIn(creatorId: string): Promise<{ ok: true; optedIn: boolean } | Fail> {
  const { data, error } = await createAdminClient().from("exclusive_affiliate_creator_optins").select("opted_in").eq("creator_id", creatorId).maybeSingle();
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't load that setting.", 503);
  return { ok: true, optedIn: !!(data as Row | null)?.opted_in };
}

export async function setCreatorOptIn(creatorId: string, on: boolean): Promise<{ ok: true; optedIn: boolean } | Fail> {
  const db = createAdminClient();
  const { error } = await db.from("exclusive_affiliate_creator_optins").upsert({ creator_id: creatorId, opted_in: on, updated_at: new Date().toISOString() }, { onConflict: "creator_id" });
  if (error) return MISSING(error.message) ? fail(UNAVAILABLE, 503) : fail("Couldn't save that setting.", 500);
  await db.from("financial_audit_log").insert({ actor_id: creatorId, action: on ? "xaff_creator_opted_in" : "xaff_creator_opted_out", target_type: "exclusive_affiliate_creator", target_id: creatorId, details: {} }).then(
    () => undefined,
    () => undefined,
  );
  return { ok: true, optedIn: on };
}

export interface ClickResult {
  /** where to send the visitor: the creator's Exclusive tab (or the home page for a link that tracks nothing) */
  destination: string;
  clickId: string | null;
}

/** GET /x/<code>[/<handle>]: resolve, record the click (and attribute a signed-in visitor), and pick the destination. */
export async function recordClick(code: string, creatorHandle: string | null, visitorId: string | null): Promise<ClickResult> {
  const db = createAdminClient();
  let creatorId: string | null = null;
  let creatorPath: string | null = null;
  if (creatorHandle) {
    const h = creatorHandle.trim().replace(/^@/, "").toLowerCase();
    if (!HANDLE_RE.test(h)) return { destination: "/", clickId: null };
    const { data } = await db.from("profiles").select("id, handle").eq("handle", h).maybeSingle();
    if (!data) return { destination: "/", clickId: null };
    creatorId = (data as Row).id as string;
    creatorPath = profilePath((data as Row).handle as string);
  }
  if (!isXaffCode(code)) return { destination: creatorPath ? `${creatorPath}?tab=sub` : "/", clickId: null };
  const { data, error } = await db.rpc("xaff_record_click", { p_code: code, p_creator: creatorId, p_visitor: visitorId });
  const r = (error ? null : data) as { ok?: boolean; click_id?: string; creator_id?: string; reason?: string } | null;
  if (error) console.warn("[xaff] click not recorded", { error: error.message.slice(0, 160) });
  // the destination is the creator's Exclusive tab even when the click tracks nothing (an opted-out creator, a paused programme)
  if (!creatorPath) {
    const target = r?.creator_id ?? (await db.from("exclusive_affiliates").select("user_id").eq("code", code).maybeSingle()).data?.user_id;
    if (target) {
      const p = await db.from("profiles").select("handle").eq("id", target as string).maybeSingle();
      if ((p.data as Row | null)?.handle) creatorPath = profilePath((p.data as Row).handle as string);
    }
  }
  return { destination: creatorPath ? `${creatorPath}?tab=sub` : "/", clickId: r?.ok && isClickId(r.click_id) ? r.click_id : null };
}

/**
 * Attributes the visitor's clicks to them — called by checkout BEFORE the payment opens (spec F), so a login redirect
 * or a different browser at payment time can't lose it. Each id is validated by the database (exists, within the
 * window, not self-referral, affiliate still approved; a converted pair never moves). Bounded and fail-open: an
 * attribution problem never blocks a subscription.
 */
export async function claimClicks(userId: string, clickIds: readonly string[]): Promise<number> {
  const ids = [...new Set(clickIds.filter(isClickId).map((x) => x.toLowerCase()))].slice(0, 6);
  if (!ids.length) return 0;
  const db = createAdminClient();
  // oldest first, so the newest valid click is applied last (last click wins — the database compares click times too)
  let changed = 0;
  for (const id of ids.reverse()) {
    const { data, error } = await db.rpc("xaff_attribute", { p_subscriber: userId, p_click: id });
    if (error) {
      if (!MISSING(error.message)) console.warn("[xaff] attribution failed", { error: error.message.slice(0, 160) });
      return changed;
    }
    if ((data as { changed?: boolean } | null)?.changed) changed++;
  }
  return changed;
}

/** The 10-minute reconcile: deferred steps, holds that ended, available money paid into SUB balances. */
export async function sweepExclusiveAffiliates(): Promise<{ retried: number; released: number; paid: number } | { skipped: string }> {
  const { data, error } = await createAdminClient().rpc("xaff_release", { p_affiliate: null, p_limit: 200 });
  if (error) {
    if (MISSING(error.message)) return { skipped: "0318 not applied" };
    throw new Error(error.message);
  }
  const r = (data ?? {}) as Row;
  return { retried: num(r.retried), released: num(r.released), paid: num(r.paid) };
}
