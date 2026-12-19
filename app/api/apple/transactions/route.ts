import { NextResponse } from "next/server";
import { z } from "zod";

import { applySignedTransaction, type AppleRefusal } from "@/lib/apple/transactions";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ signedTransactions: z.array(z.string().min(20).max(64_000)).min(1).max(20) }).strict();

/** What the app shows for a refusal. Never the reason code's internals, never a link to another way to pay. */
function messageOf(reason: AppleRefusal): string {
  switch (reason) {
    case "disabled":
      return "Purchases aren't available in the app right now.";
    case "other_account":
      return "This purchase belongs to another Frenz account.";
    case "other_active_subscription":
      return "You already have an AI plan. Apple can refund this purchase: open reportaproblem.apple.com.";
    case "unknown_product":
    case "wrong_app":
      return "This purchase isn't one Frenz sells.";
    case "unavailable":
      return "We couldn't finish this yet. It will be added automatically, or try Restore purchases.";
    default:
      return "Apple couldn't confirm this purchase.";
  }
}

/**
 * POST /api/apple/transactions { signedTransactions: [jws…] } — the iPhone app sends what StoreKit 2 gave it after a
 * purchase, a restore or an unfinished transaction at launch. Each is verified against Apple's certificate chain and
 * granted once (lib/apple/transactions.ts, 0362). The app finishes a transaction only after this answers `ok` for it.
 */
export async function POST(request: Request) {
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await aiJobCreateLimiter.limit(`apple-tx:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Nothing to confirm." }, { status: 400 });
  const results = [];
  for (const jws of parsed.data.signedTransactions) {
    const out = await applySignedTransaction(user.id, jws);
    // `finish`: the app may finish (close) the StoreKit transaction — it is either delivered or can never be
    results.push(out.ok ? { ...out, finish: true } : { ok: false, finish: out.reason !== "unavailable" && out.reason !== "disabled", reason: out.reason, error: messageOf(out.reason) });
  }
  return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
}
