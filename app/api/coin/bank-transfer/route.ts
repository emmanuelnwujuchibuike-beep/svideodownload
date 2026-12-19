import { refuseForPlatform } from "@/lib/payments/eligibility";
import { NextResponse } from "next/server";

import { bankTransferRate, frenzVirtualAccount } from "@/lib/bachs/virtual-account-server";
import { getLandingSettings } from "@/lib/landing/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/coin/bank-transfer — how to add Frenz Coins by bank transfer (0357): the Frenz Bachs account number, the
 * member's own wallet number to put in the narration, the naira rate a transfer is converted at, the hold, and their
 * recent transfers. Moves no money. Website cookie or the native app's Bearer token.
 */
export async function GET(request: Request) {
  // 0362: the bank-transfer details are a coin purchase outside Apple — not in the iPhone app
  const notHere = await refuseForPlatform(request, "coin_pack", "other_provider");
  if (notHere) return notHere;
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const db = createAdminClient();
  const [settings, account, rate, wallet, recent] = await Promise.all([
    getLandingSettings(),
    frenzVirtualAccount(),
    bankTransferRate(),
    db.rpc("ensure_wallet_number", { p_user: user.id }),
    db.from("bank_transfer_deposits").select("charge_id, amount_minor, currency, amount_cents, status, received_at").eq("user_id", user.id).order("received_at", { ascending: false }).limit(10),
  ]);
  const coin = settings.frenzCoin;
  const walletNumber = typeof wallet.data === "string" ? wallet.data : null;
  const available = coin.enabled && coin.deposits.enabled && !!account && !!rate && !!walletNumber;
  return NextResponse.json(
    {
      available,
      account,
      walletNumber,
      // kobo per US dollar, the rate a transfer is converted at (after Bachs's fee: 1 %, at most NGN 300)
      koboPerUsd: rate,
      holdHours: coin.deposits.holdHours,
      recent: (recent.data ?? []).map((r) => ({ id: r.charge_id as string, paidMinor: Number(r.amount_minor), currency: r.currency as string, amountCents: r.amount_cents === null ? null : Number(r.amount_cents), status: r.status as string, receivedAt: r.received_at as string })),
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
