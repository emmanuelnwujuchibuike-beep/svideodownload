import "server-only";

import { createKorapayPayout, KorapayHttpError, KorapayLocalRefusal, resolveKorapayAccount } from "@/lib/korapay/client";
import { korapayEnabled } from "@/lib/korapay/config";
import { createAdminClient } from "@/lib/supabase/admin";

import { sameAccountHolder } from "./account-holder";
import { KORAPAY_PAYOUT_REF } from "./payout-refs";
import { payoutQuote } from "./payout-quote";
import { resolveWithdrawal } from "./withdrawals";

/**
 * Korapay payouts (owner, 2026-12-11: "withdrawals off Paystack / Flutterwave" — Korapay pays African banks, everyone
 * else withdraws in crypto). Same safety rules as the Flutterwave rail it replaces:
 *
 *   reference  frenz_kpd_<withdrawal id> — fixed per withdrawal and RECORDED before Korapay is called, so a retry can
 *              never pay twice (Korapay refuses a reused reference) and every later step asks Korapay about it.
 *   account    resolved with Korapay first: the holder it names must match the one the member confirmed.
 *   unknown    a timeout / 5xx / unmarked relay answer is NOT a failure (Korapay's docs: verify before treating a payout
 *              as failed). The withdrawal moves to processing with the reference, the money stays held, and the
 *              webhook (transfer.success / transfer.failed) or the reconcile sweep settles it.
 *   amount     the withdrawal's naira value (payoutQuote — the same rate as before), sent in NGN.
 *   IP         Korapay payouts need a whitelisted IP: KORAPAY_VIA_WORKER=1 sends these calls through the Railway worker.
 */

type Row = Record<string, unknown>;

/** Nigerian bank withdrawals — the bank the member picked from the Nigerian list (payout_method "paystack" by history). */
const NG_BANK_METHOD = "paystack";

/** A Korapay answer that proves nothing was sent: our own refusal, or a 4xx from Korapay itself. */
function definite(e: unknown): boolean {
  if (e instanceof KorapayLocalRefusal) return true;
  return e instanceof KorapayHttpError && e.httpStatus >= 400 && e.httpStatus < 500;
}

async function memberEmail(userId: unknown): Promise<string | null> {
  if (typeof userId !== "string") return null;
  try {
    const { data } = await createAdminClient().auth.admin.getUserById(userId);
    return data.user?.email ?? null;
  } catch {
    return null;
  }
}

export async function payWithdrawalViaKorapay(withdrawalId: string, adminId: string | null): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const db = createAdminClient();
  const { data } = await db.from("withdrawal_requests").select("*").eq("id", withdrawalId).maybeSingle();
  const w = data as Row | null;
  if (!w) return { ok: false, error: "Not found." };
  if (w.payout_method !== NG_BANK_METHOD) return { ok: false, error: "This withdrawal isn't to a Nigerian bank account." };
  if (!["pending", "reviewing", "approved"].includes(w.status as string)) return { ok: false, error: `It is already ${w.status as string}.` };
  const details = (w.payout_details ?? {}) as Row;
  const bankCode = String(details.bankCode ?? "");
  const accountNumber = String(details.accountNumber ?? "");
  const accountName = String(details.accountName ?? "");
  if (!bankCode || !accountNumber || !accountName) return { ok: false, error: "The bank details are incomplete." };
  if (!korapayEnabled()) return { ok: false, error: "Korapay isn't configured (KORAPAY_SECRET_KEY)." };
  const email = await memberEmail(w.user_id);
  if (!email) return { ok: false, error: "The member has no email address, which Korapay needs for a payout." };

  const quote = await payoutQuote(w);
  if (!quote.ok) return { ok: false, error: quote.error };
  const kobo = quote.kobo;
  if (kobo < 10_000) return { ok: false, error: "The payout is below the minimum transfer." };

  // the account Korapay would pay must be the one the member confirmed
  try {
    const named = await resolveKorapayAccount({ bankCode, accountNumber, country: "NG" });
    if (!sameAccountHolder(named, accountName)) return { ok: false, error: "Korapay names a different account holder for these bank details." };
  } catch (e) {
    return { ok: false, error: `Korapay couldn't confirm the account: ${e instanceof Error ? e.message : "unknown"}` };
  }

  // approved first, so a failure from here on is a withdrawal waiting to be paid, never lost money
  if (w.status !== "approved") {
    const moved = await resolveWithdrawal({ id: withdrawalId, status: "approved", adminId, note: "Approved for payout" });
    if (!moved.ok) return { ok: false, error: "Couldn't approve it." };
  }
  const reference = KORAPAY_PAYOUT_REF(withdrawalId);
  // RECORDED before Korapay is called; another rail's reference on the row means a transfer may already exist there
  const { data: cur } = await db.from("withdrawal_requests").select("payout_reference").eq("id", withdrawalId).maybeSingle();
  const had = ((cur as Row | null)?.payout_reference as string | null | undefined) ?? null;
  if (had && had !== reference) return { ok: false, error: "Another payout was already attempted for this withdrawal. Check it before paying again." };
  const markQ = db.from("withdrawal_requests").update({ payout_reference: reference, updated_at: new Date().toISOString() }).eq("id", withdrawalId).eq("status", "approved");
  const { data: marked, error: markError } = await (had ? markQ.eq("payout_reference", reference) : markQ.is("payout_reference", null)).select("id");
  if (markError || !(marked ?? []).length) return { ok: false, error: "Couldn't record the payout reference, so nothing was sent." };

  let status = "processing";
  let uncertain = false;
  try {
    status = (await createKorapayPayout({ reference, amountMinor: kobo, currency: "NGN", bankCode, accountNumber, name: accountName, email, narration: "Frenz withdrawal" })).status;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown";
    if (/duplicate/i.test(msg) && /reference/i.test(msg)) {
      // a reused reference means it was already sent: the idempotency working, not a failure
    } else if (definite(e)) {
      // nothing was sent: take the reference back off so the withdrawal can be paid again later
      await db.from("withdrawal_requests").update({ payout_reference: null, updated_at: new Date().toISOString() }).eq("id", withdrawalId).eq("status", "approved").eq("payout_reference", reference);
      return { ok: false, error: `Korapay didn't send it: ${msg}` };
    } else {
      uncertain = true;
    }
  }
  if (status === "failed" && !uncertain) {
    // Korapay took the request and failed it at once: the money returns, as a transfer.failed would do
    const out = await resolveWithdrawal({ id: withdrawalId, status: "rejected", adminId, note: "Korapay: the payout failed. The money was returned.", payoutReference: reference });
    return out.ok ? { ok: false, error: "Korapay failed the payout. The money was returned to the member." } : { ok: false, error: "Korapay failed the payout and the withdrawal didn't update." };
  }
  const done = status === "success" && !uncertain;
  const note = uncertain
    ? `Outcome unknown: the payout request to Korapay didn't get a clear answer. Held until Korapay confirms by reference ${reference}.`
    : `Korapay payout of NGN ${(kobo / 100).toFixed(2)} at ${quote.label}`;
  const out = await resolveWithdrawal({ id: withdrawalId, status: done ? "completed" : "processing", adminId, note, payoutReference: reference });
  if (uncertain) return out.ok ? { ok: true, status: "unknown" } : { ok: false, error: "The payout's outcome is unknown and the withdrawal didn't update. Don't pay it again: check the reference in Korapay." };
  return out.ok ? { ok: true, status } : { ok: false, error: "Sent, but the withdrawal didn't update. The webhook will finish it." };
}
