import "server-only";

import { randomUUID } from "node:crypto";

import { depositRulesForDb, type FrenzCoinConfig } from "@/lib/coin/config";
import { coinMemberLabel, notifyCoin, notifyCoinAdmins } from "@/lib/coin/notify";
import { createAdminClient } from "@/lib/supabase/admin";

import { cryptoRail, depositRails, explorerTxUrl, normalizeTxHash, type CryptoChain, type CryptoRail } from "./rails";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  FRENZ COIN DEPOSITS IN STABLECOINS — admin-verified (owner, 2026-11-03; migration 0319)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * 1. The member picks an amount and a rail; `beginCryptoDeposit` opens an ordinary coin-deposit attempt (provider
 *    `crypto`) and its claim, and hands back OUR address on that rail and the exact amount to send.
 * 2. They send it from their exchange or wallet and paste the transaction hash (`submitCryptoDepositTx`). The hash is
 *    normalised for its chain; one transaction backs one live claim per chain (the database refuses a second).
 * 3. An admin looks the transaction up on the chain's explorer and approves or rejects it (`reviewCryptoDeposit`, behind
 *    the financial gate in the route). Approval credits through the same settle_coin_deposit as every deposit — so the
 *    coins land on the admin's deposit hold, and the existing sweep tells the member ("Deposit received", "available").
 *
 * Nothing here trusts the browser: the member is the session, the rail and its address are the server's settings, the
 * amount is validated against the deposit rules again in SQL, and coins exist only after an administrator's decision.
 */

const KEY = /^[A-Za-z0-9_-]{8,80}$/;
const MISSING = (m: string) => /begin_crypto_deposit|submit_crypto_deposit_tx|review_crypto_deposit|expire_crypto_deposits|crypto_deposit_claims|schema cache|does not exist/i.test(m);
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const amountText = (cents: number, asset: string) => `${(cents / 100).toFixed(2)} ${asset}`;

type Fail = { ok: false; status: number; reason: string; error: string };
const fail = (status: number, reason: string, error: string): Fail => ({ ok: false, status, reason, error });

export type CryptoClaimStatus = "awaiting_payment" | "submitted" | "approved" | "rejected" | "expired";

/** What the member sees about one crypto deposit. No admin identity, no other member's data. */
export interface CryptoDepositView {
  reference: string;
  railId: string;
  label: string;
  asset: string;
  networkName: string;
  /** OUR address they send to (the one shown when it opened — an address change later never moves an open deposit) */
  address: string;
  amountCents: number;
  /** what to send, in the coin ("25.00 USDT") */
  sendText: string;
  status: CryptoClaimStatus;
  txHash: string | null;
  expiresAt: string;
  creditedCents: number | null;
  /** the admin's reason, shown on a rejection only */
  rejectReason: string | null;
  createdAt: string;
}

type ClaimRow = { reference: string; user_id: string; rail: string; asset: string; chain: string; address: string; amount_cents: number | string; tx_hash: string | null; status: string; expires_at: string; submitted_at: string | null; credited_cents: number | string | null; reviewed_at: string | null; review_note: string | null; created_at: string };
const COLS = "reference, user_id, rail, asset, chain, address, amount_cents, tx_hash, status, expires_at, submitted_at, credited_cents, reviewed_at, review_note, created_at";

function view(r: ClaimRow): CryptoDepositView {
  const rail = cryptoRail(r.rail);
  const cents = Number(r.amount_cents);
  return {
    reference: r.reference,
    railId: r.rail,
    label: rail?.label ?? `${r.asset} · ${r.chain}`,
    asset: r.asset,
    networkName: rail?.networkName ?? r.chain,
    address: r.address,
    amountCents: cents,
    sendText: amountText(cents, r.asset),
    status: r.status as CryptoClaimStatus,
    txHash: r.tx_hash,
    expiresAt: r.expires_at,
    creditedCents: r.credited_cents == null ? null : Number(r.credited_cents),
    rejectReason: r.status === "rejected" ? r.review_note : null,
    createdAt: r.created_at,
  };
}

/** Rails offered to members right now (display; the open re-checks). Empty when crypto deposits are off. */
export function cryptoDepositOptions(c: FrenzCoinConfig): { id: string; label: string; asset: string; networkName: string }[] {
  if (!c.enabled || !c.deposits.enabled) return [];
  return depositRails(c.crypto).map((r) => ({ id: r.id, label: r.label, asset: r.asset, networkName: r.networkName }));
}

export type CryptoDepositStart = { ok: true; deposit: CryptoDepositView; reused: boolean } | Fail;

const BEGIN_REFUSALS: Record<string, [number, string]> = {
  invalid: [400, "That request isn't valid."],
  idempotency_conflict: [409, "That request was already used for another amount. Try again."],
  rules_invalid: [503, "Deposits aren't available right now."],
  disabled: [503, "Frenz Coin deposits aren't available right now."],
  suspended: [403, "Deposits are paused on your account. Contact support."],
};

export async function beginCryptoDeposit(opts: { userId: string; amountCents: unknown; idempotencyKey: unknown; railId: unknown; config: FrenzCoinConfig }): Promise<CryptoDepositStart> {
  const c = opts.config;
  if (!c.enabled || !c.deposits.enabled || !c.crypto.deposits) return fail(503, "disabled", "Crypto deposits aren't available right now.");
  const amount = opts.amountCents;
  const key = opts.idempotencyKey;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0 || typeof key !== "string" || !KEY.test(key)) return fail(400, "invalid", "That request isn't valid.");
  if (amount < c.deposits.minCents || amount > c.deposits.maxCents) return fail(400, "amount_out_of_range", `Deposit between ${usd(c.deposits.minCents)} and ${usd(c.deposits.maxCents)}.`);
  const rail = depositRails(c.crypto).find((r) => r.id === opts.railId);
  if (!rail) return fail(400, "rail_unavailable", "That coin and network isn't available. Pick another.");
  const address = c.crypto.rails[rail.id]!.address;

  const db = createAdminClient();
  const reference = `frenz_coin_dep_cx_${randomUUID()}`;
  const { data, error } = await db.rpc("begin_crypto_deposit", {
    p_user: opts.userId, p_reference: reference, p_amount_cents: amount, p_rail: rail.id, p_asset: rail.asset, p_chain: rail.chain, p_address: address,
    p_idempotency: key, p_rules: depositRulesForDb(c), p_expiry_hours: c.crypto.expiryHours,
  });
  if (error) return MISSING(error.message) ? fail(503, "not_available", "Crypto deposits arrive with the next update.") : fail(500, "error", "Couldn't start the deposit. Try again.");
  const r = data as { ok?: boolean; reason?: string; reference?: string; min?: number; max?: number } | null;
  if (r?.ok) {
    const opened = await claimFor(opts.userId, reference);
    return opened ? { ok: true, deposit: opened, reused: false } : fail(500, "error", "Couldn't start the deposit. Try again.");
  }
  // a replay of this request, or a deposit already open: the member gets THAT one back (never two at once)
  if ((r?.reason === "existing" || r?.reason === "open") && r.reference) {
    const open = await claimFor(opts.userId, r.reference);
    if (open && (open.status === "awaiting_payment" || open.status === "submitted")) return { ok: true, deposit: open, reused: true };
    if (open && r.reason === "existing") return { ok: true, deposit: open, reused: true };
  }
  if (r?.reason === "amount_out_of_range") return fail(400, "amount_out_of_range", `Deposit between ${usd(Number(r.min ?? c.deposits.minCents))} and ${usd(Number(r.max ?? c.deposits.maxCents))}.`);
  const [status, error2] = BEGIN_REFUSALS[r?.reason ?? ""] ?? [500, "Couldn't start the deposit. Try again."];
  return fail(status, r?.reason ?? "error", error2);
}

async function claimFor(userId: string, reference: string): Promise<CryptoDepositView | null> {
  const { data } = await createAdminClient().from("crypto_deposit_claims").select(COLS).eq("reference", reference).eq("user_id", userId).maybeSingle();
  return data ? view(data as ClaimRow) : null;
}

/** The member's crypto deposit to show on the wallet: the open one, else the latest decided in the last 14 days. */
export async function myCryptoDeposit(userId: string): Promise<CryptoDepositView | null> {
  const db = createAdminClient();
  await db.rpc("expire_crypto_deposits", { p_user: userId }).then(() => null, () => null);
  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data, error } = await db.from("crypto_deposit_claims").select(COLS).eq("user_id", userId).gte("created_at", since).order("created_at", { ascending: false }).limit(5);
  if (error || !data?.length) return null;
  const rows = data as ClaimRow[];
  const open = rows.find((r) => r.status === "awaiting_payment" || r.status === "submitted");
  return view(open ?? rows[0]!);
}

export type CryptoSubmit = { ok: true; deposit: CryptoDepositView } | Fail;

const SUBMIT_REFUSALS: Record<string, [number, string]> = {
  invalid: [400, "That doesn't look like a transaction hash for this network."],
  not_found: [404, "We couldn't find that deposit."],
  not_open: [409, "This deposit was already decided."],
  expired: [409, "This deposit expired before a transaction was added. Start a new one — if you already sent the coins, contact support with the transaction hash."],
  tx_used: [409, "That transaction is already linked to a deposit."],
};

export async function submitCryptoDepositTx(opts: { userId: string; reference: unknown; txHash: unknown }): Promise<CryptoSubmit> {
  if (typeof opts.reference !== "string" || !/^frenz_coin_dep_cx_[0-9a-f-]{36}$/.test(opts.reference)) return fail(400, "invalid", "That request isn't valid.");
  const claim = await claimFor(opts.userId, opts.reference);
  if (!claim) return fail(404, "not_found", SUBMIT_REFUSALS.not_found![1]);
  const rail = cryptoRail(claim.railId);
  const tx = rail ? normalizeTxHash(rail.chain, opts.txHash) : null;
  if (!tx) return fail(400, "invalid", SUBMIT_REFUSALS.invalid![1]);
  const { data, error } = await createAdminClient().rpc("submit_crypto_deposit_tx", { p_user: opts.userId, p_reference: opts.reference, p_tx_hash: tx });
  if (error) return MISSING(error.message) ? fail(503, "not_available", "Crypto deposits arrive with the next update.") : fail(500, "error", "Couldn't save the transaction. Try again.");
  const r = data as { ok?: boolean; reason?: string; duplicate?: boolean } | null;
  if (!r?.ok) {
    const [status, msg] = SUBMIT_REFUSALS[r?.reason ?? ""] ?? [500, "Couldn't save the transaction. Try again."];
    return fail(status, r?.reason ?? "error", msg);
  }
  const updated = (await claimFor(opts.userId, opts.reference)) ?? claim;
  if (!r.duplicate) {
    // the admins hear about it (their alert channel, once per deposit)
    void (async () => {
      const who = await coinMemberLabel(opts.userId).catch(() => "A member");
      await notifyCoinAdmins(`crypto-deposit:${opts.reference}`, opts.userId, {
        kind: "crypto_deposit_submitted",
        title: "Crypto deposit to check",
        summary: `${who} sent ${updated.sendText} on ${updated.networkName}. Check it and approve in Admin → Frenz Coin → Crypto.`,
        rows: [
          { label: "Amount", value: updated.sendText },
          { label: "Network", value: updated.networkName },
          { label: "Transaction", value: tx },
        ],
        feeCents: 0,
      });
    })().catch(() => {});
  }
  return { ok: true, deposit: updated };
}

/* ── the admin side ─────────────────────────────────────────────────────────────────────────────────────────── */

export interface AdminCryptoDeposit extends CryptoDepositView {
  userId: string;
  member: string;
  chain: CryptoChain;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  /** where the admin checks it: the transaction on the chain's explorer, and our receiving address */
  explorerUrl: string | null;
}

export async function listCryptoDeposits(filter: { status?: CryptoClaimStatus | "all"; limit?: number } = {}): Promise<{ ok: true; items: AdminCryptoDeposit[] } | Fail> {
  const db = createAdminClient();
  let q = db.from("crypto_deposit_claims").select(COLS).order("created_at", { ascending: false }).limit(Math.min(200, Math.max(1, filter.limit ?? 50)));
  if (filter.status && filter.status !== "all") q = q.eq("status", filter.status);
  const { data, error } = await q;
  if (error) return MISSING(error.message) ? fail(503, "not_available", "Run migration 0319 first.") : fail(500, "error", "Couldn't load crypto deposits.");
  const rows = (data ?? []) as ClaimRow[];
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const { data: profiles } = ids.length ? await db.from("profiles").select("id, handle, display_name").in("id", ids) : { data: [] };
  const names = new Map(((profiles ?? []) as { id: string; handle: string | null; display_name: string | null }[]).map((p) => [p.id, p.handle ? `${p.display_name || "Member"} (@${p.handle})` : p.display_name || "Member"]));
  return {
    ok: true,
    items: rows.map((r) => {
      const rail = cryptoRail(r.rail);
      return { ...view(r), userId: r.user_id, member: names.get(r.user_id) ?? "Member", chain: r.chain as CryptoChain, submittedAt: r.submitted_at, reviewedAt: r.reviewed_at, reviewNote: r.review_note, explorerUrl: rail && r.tx_hash ? explorerTxUrl(rail, r.tx_hash) : null };
    }),
  };
}

export type CryptoReview = { ok: true; status: "approved" | "rejected"; creditedCents: number | null; duplicate: boolean } | Fail;

const REVIEW_REFUSALS: Record<string, [number, string]> = {
  invalid: [400, "That request isn't valid."],
  not_found: [404, "No such crypto deposit."],
  not_reviewable: [409, "This deposit isn't waiting for a decision."],
  note_required: [400, "Add a note: a rejection, or crediting a different amount, needs one."],
  amount_out_of_range: [400, "That amount is outside the deposit limit."],
};

/** An administrator's decision (the route has already checked the role, a fresh password and the dashboard lock). */
export async function reviewCryptoDeposit(input: { reference: string; adminId: string; approve: boolean; creditedCents: number | null; note: string }): Promise<CryptoReview> {
  const { data, error } = await createAdminClient().rpc("review_crypto_deposit", { p_reference: input.reference, p_admin: input.adminId, p_approve: input.approve, p_credited_cents: input.creditedCents, p_note: input.note || null });
  if (error) {
    if (MISSING(error.message)) return fail(503, "not_available", "Run migration 0319 first.");
    // settle_coin_deposit refused inside the decision (rolled back): a held review, a refund or a mismatch on the attempt
    return fail(409, "settle_refused", "The deposit couldn't be credited — its attempt isn't settleable. Check it in Admin → Payments.");
  }
  const r = data as { ok?: boolean; reason?: string; status?: string; credited?: number; user_id?: string; duplicate?: boolean } | null;
  if (!r?.ok) {
    const [status, msg] = REVIEW_REFUSALS[r?.reason ?? ""] ?? [500, "Couldn't record the decision."];
    return fail(status, r?.reason ?? "error", msg);
  }
  if (r.status === "rejected" && !r.duplicate && r.user_id) {
    const note = input.note.trim().slice(0, 300);
    await notifyCoin(r.user_id, `crypto-deposit-rejected:${input.reference}`, "coin_deposit_update", { title: "Crypto deposit not credited", body: `We couldn't verify your crypto deposit: ${note}`, genericBody: "Your crypto deposit couldn't be verified." }, {
      email: { subject: "Your crypto deposit couldn't be verified", heading: "Crypto deposit not credited", intro: `We checked the transaction you sent and couldn't credit it: ${note}`, body: `Reference: ${input.reference}. If you believe this is wrong, reply to support with the transaction hash.` },
    });
  }
  // an approval is announced by the deposit sweep ("Deposit received", then "available") like every coin deposit
  return { ok: true, status: r.status === "rejected" ? "rejected" : "approved", creditedCents: r.credited == null ? null : Number(r.credited), duplicate: r.duplicate === true };
}

/** The cron sweep: unpaid claims past their time are closed (a claim with a hash is never expired). */
export async function expireCryptoDeposits(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("expire_crypto_deposits", { p_user: null });
  if (error) return 0;
  return Number(data ?? 0);
}

export type { CryptoRail };

/**
 * Owner 2026-11-06: a member may withdraw in crypto only if they have deposited in crypto (an APPROVED claim). Fails
 * CLOSED: if the lookup errors the member is treated as not eligible (a bank withdrawal still works).
 */
export async function hasApprovedCryptoDeposit(userId: string): Promise<boolean> {
  const { data, error } = await createAdminClient().from("crypto_deposit_claims").select("reference").eq("user_id", userId).eq("status", "approved").limit(1);
  return !error && !!data && data.length > 0;
}
