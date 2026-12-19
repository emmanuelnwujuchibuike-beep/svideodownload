import { NextResponse } from "next/server";
import { z } from "zod";

import { APPLE_RENEWING_MESSAGE, appleRenewingAiPlan } from "@/lib/apple/transactions";
import { platformOf } from "@/lib/payments/eligibility";
import { buyPlanWithCoins, setPlanAutoRenew } from "@/lib/plans/wallet-plans";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// the browser names the plan and whether to renew from the wallet — never an amount (the server prices it)
const schema = z.object({ target: z.enum(["ai_plan", "site_plan"]), plan: z.enum(["ai_pro", "ai_max", "pro", "business"]), autoRenew: z.boolean().optional() }).strict();

/**
 * POST /api/plans/wallet-pay — one period of AI Pro / AI Max or Pro / Business paid with Frenz Coin (0321). The price is
 * the plan's own US-dollar price; AVAILABLE coins only; the debit and the plan are one database transaction. Never beside
 * a card plan that still renews. `autoRenew` switches "renew from my wallet" on for this kind of plan.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first.", login: true }, { status: 401 });
  const burst = await aiJobCreateLimiter.limit(`plan-wallet:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  const { target, plan } = parsed.data;
  if ((target === "ai_plan") !== plan.startsWith("ai_")) return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  // 0362: never a second AI plan beside one Apple still renews
  if (target === "ai_plan" && (await appleRenewingAiPlan(user.id))) return NextResponse.json({ error: APPLE_RENEWING_MESSAGE, code: "RENEWING_ELSEWHERE" }, { status: 409 });
  const inApp = platformOf(request) === "ios";
  const out = await buyPlanWithCoins({ userId: user.id, target, plan, source: "member", inApp });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason, neededCents: "neededCents" in out ? out.neededCents : undefined, availableCents: "availableCents" in out ? out.availableCents : undefined }, { status: out.status });
  // renewing from the wallet runs without the app, so it is never switched on from iPhone (Q1)
  const autoRenew = parsed.data.autoRenew === true && !inApp ? (await setPlanAutoRenew(user.id, target, true)).ok : false;
  return NextResponse.json({ ok: true, periodEnd: out.periodEnd, balanceCents: out.balanceCents, cents: out.cents, autoRenew }, { headers: { "Cache-Control": "private, no-store" } });
}
