import { after, NextResponse } from "next/server";
import { z } from "zod";

import { authorizeCoinWithdrawal } from "@/lib/coin/authorization";
import { coinMemberLabel, notifyCoin, notifyCoinAdmins } from "@/lib/coin/notify";
import { requestCoinWithdrawal } from "@/lib/coin/server";
import { hasApprovedCryptoDeposit } from "@/lib/crypto/deposits";
import { cryptoPayoutDetails, CRYPTO_PAYOUT_METHOD } from "@/lib/crypto/withdrawals";
import { getLandingSettings } from "@/lib/landing/settings";
import { aiJobCreateLimiter, clientId, pinLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z
  .object({
    grossCents: z.number().int().positive().max(100_000_000),
    rail: z.string().max(40),
    address: z.string().trim().max(128),
    idempotencyKey: z.string().max(80),
    // the member's six-digit TRANSACTION PIN. Never logged, never stored, never echoed.
    pin: z.string().max(12),
  })
  .strict();

/**
 * POST /api/coin/crypto-withdrawals — withdraw Frenz Coins to a stablecoin address (owner, 2026-11-03). The same rules as
 * a bank withdrawal (lib/coin/server.ts requestCoinWithdrawal → request_coin_withdrawal_with_pin): a confirmed email,
 * the PIN, the fee taken from the amount, the limits, one open at a time, the coins held. Only a network the admin
 * switched on, and an address valid on it (checked BEFORE the PIN attempt, so a typo never spends one). No naira rate
 * is involved: the member receives the net amount in the coin. Nothing is sent here — an administrator sends it by hand
 * and records the transaction (lib/crypto/withdrawals.ts).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  if (!user.email_confirmed_at) return NextResponse.json({ error: "Confirm your email address before withdrawing.", reason: "email_unconfirmed" }, { status: 403 });
  const burst = await aiJobCreateLimiter.limit(`coin-withdraw:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const c = (await getLandingSettings()).frenzCoin;
  if (!c.enabled || !c.withdrawals.enabled || !c.crypto.withdrawals) return NextResponse.json({ error: "Crypto withdrawals aren't available right now.", reason: "disabled" }, { status: 503 });
  if (!(await hasApprovedCryptoDeposit(user.id))) return NextResponse.json({ error: "Crypto withdrawals are for members who have deposited with crypto. Withdraw to your bank instead.", reason: "crypto_deposit_required" }, { status: 403 });
  const details = cryptoPayoutDetails(c, parsed.data.rail, parsed.data.address);
  if (!details) return NextResponse.json({ error: "Check the network and the address — it must be a valid address on that network.", reason: "invalid_details" }, { status: 400 });
  const [byUser, byIp] = await Promise.all([pinLimiter.limit(`coin-pin:${user.id}`), pinLimiter.limit(`coin-pin-ip:${clientId(request.headers)}`)]);
  if (!byUser.success || !byIp.success) return NextResponse.json({ error: "Too many attempts — wait a moment.", reason: "rate_limited" }, { status: 429 });
  const auth = await authorizeCoinWithdrawal(user.id, parsed.data.pin, c);
  if (!auth.ok) {
    if (auth.reason === "unavailable") return NextResponse.json({ error: "Withdrawals aren't available right now. Nothing was held.", reason: "authorization_unavailable" }, { status: 503 });
    return NextResponse.json({ error: "That PIN wasn't accepted. Check it, or try again later. Nothing was held.", reason: "authorization_failed" }, { status: 403 });
  }
  const out = await requestCoinWithdrawal({ userId: user.id, grossCents: parsed.data.grossCents, method: CRYPTO_PAYOUT_METHOD, details, idempotencyKey: parsed.data.idempotencyKey, config: c, authorization: auth.authorization });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
  if (!out.duplicate) {
    const net = `${(out.netCents / 100).toFixed(2)} ${details.asset}`;
    const gross = (out.grossCents / 100).toFixed(2);
    after(async () => {
      await notifyCoin(user.id, `coin-wd:${out.id}:requested`, "coin_withdrawal_update", { title: "Withdrawal requested", body: `Your Frenz Coin withdrawal is being reviewed. You'll receive ${net} after the fee.`, genericBody: "Your withdrawal request was received." }, { priority: "medium", email: { subject: `Withdrawal requested: ${gross} in Frenz Coin`, heading: "Withdrawal requested", intro: `We received your request to withdraw ${gross}. It's held while we review it; you'll receive ${net} on ${details.networkName}.`, body: `To ${details.address}. Reference: ${out.id}` } });
      const who = await coinMemberLabel(user.id);
      await notifyCoinAdmins(`coin-wd:${out.id}:requested`, user.id, { kind: "withdrawal_requested", title: `Crypto withdrawal to send — ${gross}`, summary: `${who} asked to withdraw ${gross} (${net} on ${details.networkName})`, rows: [{ label: "Member", value: who }, { label: "Send", value: net }, { label: "Network", value: details.networkName }, { label: "Address", value: details.address }, { label: "Withdrawal", value: out.id }], feeCents: out.feeCents });
    });
  }
  return NextResponse.json({ ok: true, id: out.id, grossCents: out.grossCents, feeCents: out.feeCents, netCents: out.netCents, duplicate: out.duplicate }, { headers: { "cache-control": "no-store" } });
}
