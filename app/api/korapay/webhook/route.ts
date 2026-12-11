import { after, NextResponse } from "next/server";

import { handleFlutterwaveAdCharge } from "@/lib/ads-platform/payment-server";
import { settleAttemptFromWebhook } from "@/lib/ai/credits/plan-webhook";
import { settleFlutterwaveTopup } from "@/lib/ai/wallet/flutterwave-settle";
import { settleCoinDeposit } from "@/lib/coin/deposits";
import { verifyKorapayByReference, verifyKorapayPayout, verifyKorapaySignature } from "@/lib/korapay/client";
import { korapayEnabled } from "@/lib/korapay/config";
import { getLandingSettings } from "@/lib/landing/settings";
import { claimProviderEventStrict, markProviderEvent } from "@/lib/payments/events";
import { korapayReferencePurpose } from "@/lib/payments/references";
import { isKorapayPayoutRef } from "@/lib/rewards/payout-refs";
import { settlePaystackTransfer } from "@/lib/rewards/paystack-payouts";
import { confirmVerificationPayment } from "@/lib/social/paid-verification";
import { confirmSubPayment } from "@/lib/sub/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  POST /api/korapay/webhook (2026-12-11 — Korapay, the rail for members in Africa)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   1. `x-korapay-signature` must be the HMAC-SHA256 (hex) of `JSON.stringify(body.data)` with our secret key —
 *      Korapay signs the `data` object only. A wrong or missing signature is a 401 and nothing is read.
 *   2. Only OUR references (`frenz_…_kp_…`, lib/payments/references.ts) are handled; anything else is acknowledged.
 *   3. The delivery is claimed in `payment_provider_events` (provider korapay + event + reference): a processed
 *      duplicate is acknowledged and does nothing. The claim never fails open.
 *   4. The charge is RE-VERIFIED with Korapay's API by our reference (GET /charges/{reference}) — the body's status
 *      and amount are never believed — and routed by the reference's purpose to the SAME settle function the return
 *      page and the 10-minute reconcile use. Each checks the charge EXACTLY against the row written before the
 *      checkout and is idempotent.
 *   5. Refund and chargeback events are put on the financial audit log for an admin (no code reverses money on its own).
 *
 * Answers: 200 for a final outcome; 500 when a retry could help (Korapay unreachable, a database error, still
 * pending). Korapay retries a failed delivery for up to 72 hours.
 */

const ACK = (extra: Record<string, unknown> = {}) => NextResponse.json({ received: true, ...extra });
const RETRY = () => NextResponse.json({ error: "Retry" }, { status: 500 });

interface KorapayEvent {
  event?: string;
  data?: { reference?: string; payment_reference?: string; status?: string; amount?: number | string; currency?: string } & Record<string, unknown>;
}

export async function POST(request: Request) {
  if (!korapayEnabled()) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  let event: KorapayEvent;
  try {
    event = JSON.parse(await request.text()) as KorapayEvent;
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }
  // 1 — the signature covers `data` exactly as Korapay serialised it (JSON.stringify of the parsed object)
  if (!verifyKorapaySignature(request.headers.get("x-korapay-signature"), event.data)) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });

  const type = String(event.event ?? "");
  const data = event.data ?? {};

  // 5 — a refund or chargeback about one of our charges: logged for a person, never applied by code
  if (/^(refund|chargeback|dispute)/i.test(type)) {
    const ref = [data.payment_reference, data.reference].find((r): r is string => typeof r === "string" && korapayReferencePurpose(r) !== null);
    if (!ref) return ACK({ ignored: "not a Frenz reference" });
    const { error } = await createAdminClient()
      .from("financial_audit_log")
      .insert({ action: "korapay_provider_event_review", target_type: korapayReferencePurpose(ref), target_id: null, reference: ref, details: { provider: "korapay", event: type.slice(0, 60), status: typeof data.status === "string" ? data.status.slice(0, 40) : null, review: "Check this payment in the Korapay dashboard, then record the refund or chargeback in the admin." } });
    return error ? RETRY() : ACK({ outcome: "review" });
  }

  // 6 — a withdrawal payout (frenz_kpd_): settled only on Korapay's own answer for the reference, never on the event alone
  if (type === "transfer.success" || type === "transfer.failed") {
    const ref = typeof data.reference === "string" ? data.reference : "";
    if (!isKorapayPayoutRef(ref)) return ACK({ ignored: "not a Frenz payout" });
    const v = await verifyKorapayPayout(ref);
    if (v.kind !== "success" && v.kind !== "failed") return RETRY();
    try {
      return (await settlePaystackTransfer(v.kind === "success" ? "transfer.success" : "transfer.failed", ref)) ? ACK({ outcome: v.kind }) : RETRY();
    } catch {
      return RETRY();
    }
  }

  if (type !== "charge.success" && type !== "charge.failed") return ACK({ ignored: type || "unknown" });

  const ref = typeof data.reference === "string" ? data.reference : "";
  const purpose = korapayReferencePurpose(ref);
  if (!purpose) return ACK({ ignored: "not a Frenz reference" });

  // 3 — the claim never fails open: if the event log can't be written, Korapay is asked to retry
  const key = `${type}:${ref}`;
  const claim = await claimProviderEventStrict("korapay", key, type, ref);
  if (claim === "unavailable") return RETRY();
  if (claim === "done") return ACK({ duplicate: true });

  try {
    // 🔴 4 — the API's answer, never the body's: status, amount, currency and reference come from here
    const charge = await verifyKorapayByReference(ref);
    if (charge.status === "not_found") {
      await markProviderEvent("korapay", key, "ignored:not_found");
      return ACK({ ignored: "not found" });
    }
    if (charge.reference !== ref) {
      console.error("[korapay] verified charge is for another reference", { event: ref, verified: charge.reference });
      await markProviderEvent("korapay", key, "ignored:reference_mismatch");
      return ACK({ ignored: "reference mismatch" });
    }

    let outcome = "unknown";
    let final = true;
    switch (purpose) {
      case "wallet_topup": {
        const out = await settleFlutterwaveTopup(ref, { charge });
        if (out.kind === "credited") after(out.announce);
        outcome = out.kind;
        final = out.kind !== "pending";
        break;
      }
      case "sub_purchase": {
        const out = await confirmSubPayment(ref, { flutterwaveCharge: charge });
        outcome = out.status;
        final = out.status !== "pending";
        break;
      }
      case "verification": {
        const out = await confirmVerificationPayment(ref, { flutterwaveCharge: charge });
        outcome = out;
        final = out !== "pending";
        break;
      }
      case "ad_campaign": {
        // throws while the payment is still pending → a retry
        outcome = await handleFlutterwaveAdCharge(createAdminClient(), charge);
        break;
      }
      case "coin_deposit": {
        const out = await settleCoinDeposit(ref, { charge });
        outcome = out.kind;
        final = out.kind !== "pending" && out.kind !== "error";
        break;
      }
      case "ai_subscription":
      case "site_subscription": {
        // a Korapay month never renews, so there is no later charge to tell apart: the attempt row settles it
        const out = await settleAttemptFromWebhook(ref, (await getLandingSettings()).frenzAiPlans, charge);
        outcome = out.outcome;
        final = out.ack;
        break;
      }
    }
    if (!final) return RETRY();
    await markProviderEvent("korapay", key, `${purpose}:${outcome}`);
    return ACK();
  } catch (e) {
    console.error("[korapay] webhook processing failed — asking for a retry", { reference: ref, error: e instanceof Error ? e.name : "unknown" });
    return RETRY();
  }
}
