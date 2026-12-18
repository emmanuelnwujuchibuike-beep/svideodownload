import { after, NextResponse } from "next/server";

import { handleFlutterwaveAdCharge } from "@/lib/ads-platform/payment-server";
import { settleAttemptFromWebhook } from "@/lib/ai/credits/plan-webhook";
import { settleFlutterwaveTopup } from "@/lib/ai/wallet/flutterwave-settle";
import { acceptConvertedBachsCharge, toBachsCharge, verifyBachsByReference, verifyBachsSignature } from "@/lib/bachs/client";
import { bachsEnabled, getBachsConfig } from "@/lib/bachs/config";
import { parseVirtualAccountDeposit } from "@/lib/bachs/virtual-account";
import { handleVirtualAccountDeposit } from "@/lib/bachs/virtual-account-server";
import { settleCoinDeposit } from "@/lib/coin/deposits";
import { getLandingSettings } from "@/lib/landing/settings";
import type { VerifiedCharge } from "@/lib/payments/charge";
import { claimProviderEventStrict, markProviderEvent } from "@/lib/payments/events";
import { bachsReferencePurpose } from "@/lib/payments/references";
import { confirmVerificationPayment } from "@/lib/social/paid-verification";
import { confirmSubPayment } from "@/lib/sub/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  POST /api/bachs/webhook (2026-12-11 — Bachs, the rail for members in Africa)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   1. `X-Bachs-Signature-V2: t=…,v1=…` must be the HMAC-SHA256 of "{t}.{raw body}" with the endpoint secret, within
 *      300 s. A wrong, missing or stale signature is a 401 and nothing is read.
 *   2. Only OUR references (`frenz_…_bx_…`, lib/payments/references.ts) are handled; anything else is acknowledged.
 *   3. The delivery is claimed in `payment_provider_events` (provider bachs + event id): a processed duplicate is
 *      acknowledged and does nothing. The claim never fails open.
 *   4. The payment is asked of Bachs's API by its checkout id (bachs_checkouts, 0349). Where the API leaves the amount
 *      out, the SIGNED event's own figures are used — signed with our secret, never a browser's word. Either way it goes
 *      to the SAME settle function the return page and the sweeps use, which checks it EXACTLY against the row written
 *      before the checkout and is idempotent.
 *   5. Refund and dispute events go on the financial audit log for an admin (no code reverses money on its own).
 *   6. A bank transfer into the Frenz virtual account (checkout_id null) is credited by lib/bachs/virtual-account-server.ts.
 *
 * Answers: 200 for a final outcome; 500 when a retry could help (Bachs unreachable, a database error, still pending).
 * Bachs retries on a timeout, 5xx, 408 or 429, up to 5 times.
 */

const ACK = (extra: Record<string, unknown> = {}) => NextResponse.json({ received: true, ...extra });
const RETRY = () => NextResponse.json({ error: "Retry" }, { status: 500 });

interface BachsEvent {
  id?: string;
  type?: string;
  data?: Record<string, unknown>;
}

export async function POST(request: Request) {
  if (!bachsEnabled()) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const raw = await request.text();
  // 1 — the signature covers the raw body exactly as sent
  if (!verifyBachsSignature(raw, request.headers.get("x-bachs-signature-v2"), getBachsConfig().webhookSecret)) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  let event: BachsEvent;
  try {
    event = JSON.parse(raw) as BachsEvent;
  } catch {
    return NextResponse.json({ error: "Bad payload" }, { status: 400 });
  }
  const type = String(event.type ?? "");
  const data = event.data ?? {};

  // 6 — a bank transfer into the Frenz virtual account (0357): no checkout, no reference. The SIGNED event is the record
  // (Bachs: "the source of truth"); it is claimed by its event id, recorded by its charge id, then matched to a member
  // by a known sending account or the wallet number in the narration — anything else waits for an admin.
  if (type === "collection.succeeded") {
    const deposit = parseVirtualAccountDeposit(data);
    if (deposit) {
      const vaKey = typeof event.id === "string" && event.id ? event.id : `va:${deposit.chargeId}`;
      const vaClaim = await claimProviderEventStrict("bachs", vaKey, type, deposit.chargeId);
      if (vaClaim === "unavailable") return RETRY();
      if (vaClaim === "done") return ACK({ duplicate: true });
      try {
        const outcome = await handleVirtualAccountDeposit(typeof event.id === "string" ? event.id : null, deposit);
        if (outcome === "error") return RETRY();
        await markProviderEvent("bachs", vaKey, `bank_transfer:${outcome}`);
        return ACK({ outcome });
      } catch (e) {
        console.error("[bachs] bank transfer processing failed — asking for a retry", { charge: deposit.chargeId, error: e instanceof Error ? e.message.slice(0, 120) : "unknown" });
        return RETRY();
      }
    }
  }

  const ref = typeof data.reference === "string" ? data.reference : "";
  const purpose = bachsReferencePurpose(ref);

  // 5 — a refund or dispute about one of our payments: logged for a person, never applied by code
  if (/^(refund|dispute|chargeback)/i.test(type)) {
    if (!purpose) return ACK({ ignored: "not a Frenz reference" });
    const { error } = await createAdminClient()
      .from("financial_audit_log")
      .insert({ action: "bachs_provider_event_review", target_type: purpose, target_id: null, reference: ref, details: { provider: "bachs", event: type.slice(0, 60), status: typeof data.status === "string" ? data.status.slice(0, 40) : null, review: "Check this payment in the Bachs dashboard, then record the refund or dispute in the admin." } });
    return error ? RETRY() : ACK({ outcome: "review" });
  }

  if (!purpose) return ACK({ ignored: "not a Frenz reference" });
  // a wallet deposit whose checkout expired unpaid (the customer cancelled or walked away): closed after the API agrees
  if (type === "checkout.expired" && purpose === "coin_deposit") {
    try {
      const out = await settleCoinDeposit(ref);
      return out.kind === "error" ? RETRY() : ACK({ outcome: out.kind });
    } catch {
      return RETRY();
    }
  }
  if (type !== "collection.succeeded" && type !== "checkout.completed") return ACK({ ignored: type || "unknown" });
  // 🔴 owner 2026-12-14: a wallet deposit is credited from collection.succeeded ONLY — checkout.completed never credits it
  if (purpose === "coin_deposit" && type !== "collection.succeeded") return ACK({ ignored: "a deposit waits for collection.succeeded" });

  // 3 — the claim never fails open: if the event log can't be written, Bachs is asked to retry
  const key = typeof event.id === "string" && event.id ? event.id : `${type}:${ref}`;
  const claim = await claimProviderEventStrict("bachs", key, type, ref);
  if (claim === "unavailable") return RETRY();
  if (claim === "done") return ACK({ duplicate: true });

  try {
    // 4 — the API's answer first; the signed event's figures where the API leaves the amount out
    const fromApi = await verifyBachsByReference(ref);
    const fromEvent = type === "collection.succeeded" ? toBachsCharge(data, ref) : null;
    let charge: VerifiedCharge = fromApi;
    if (fromEvent && fromEvent.status === "success" && (fromApi.status === "not_found" || fromApi.amountMinor === null || fromApi.status !== "success")) charge = await acceptConvertedBachsCharge(fromEvent);
    if (charge.status === "not_found") {
      await markProviderEvent("bachs", key, "ignored:not_found");
      return ACK({ ignored: "not found" });
    }
    if (charge.reference !== ref) {
      console.error("[bachs] verified payment is for another reference", { event: ref, verified: charge.reference });
      await markProviderEvent("bachs", key, "ignored:reference_mismatch");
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
        // only a signed collection.succeeded reaches here (above): the one event a Bachs deposit may be credited from
        const out = await settleCoinDeposit(ref, { charge, signedCollection: type === "collection.succeeded" });
        outcome = out.kind;
        final = out.kind !== "pending" && out.kind !== "error";
        break;
      }
      case "ai_subscription":
      case "site_subscription": {
        // a month in Africa never renews: the attempt row settles it
        const out = await settleAttemptFromWebhook(ref, (await getLandingSettings()).frenzAiPlans, charge);
        outcome = out.outcome;
        final = out.ack;
        break;
      }
    }
    if (!final) return RETRY();
    await markProviderEvent("bachs", key, `${purpose}:${outcome}`);
    return ACK();
  } catch (e) {
    console.error("[bachs] webhook processing failed — asking for a retry", { reference: ref, error: e instanceof Error ? e.name : "unknown" });
    return RETRY();
  }
}
