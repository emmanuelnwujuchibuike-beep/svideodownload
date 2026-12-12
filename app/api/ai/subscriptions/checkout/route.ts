import { NextResponse } from "next/server";
import { z } from "zod";

import { aiPlanRank } from "@/lib/ai/credits/config";
import { getAiSubscription } from "@/lib/ai/credits/subscription";
import { getLandingSettings } from "@/lib/landing/settings";
import { resolvePlanCheckout } from "@/lib/ai/credits/plan-attempts";
import { openAfricaPlanMonth } from "@/lib/ai/credits/plan-oneoff";
import { aiPlanShownUsdCents } from "@/lib/payments/plan-compat";
import { africaCheckout } from "@/lib/payments/region";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { SITE_URL } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/ai/subscriptions/checkout — buy a month of AI Pro / AI Max.
 *
 * Owner 2026-12-11: Africa pays with Korapay, ONE month at a time ("monthly one-off"), at the dollar price members are
 * shown, converted by Korapay into their own currency; the rest of the world pays from the Frenz Coin wallet (crypto,
 * /api/plans/wallet-pay). Paystack and Flutterwave take no new plans. `region` is the member's manual pick on the region
 * page, checked against the device's own location (lib/payments/region.ts). Nothing is activated here: the webhook, the
 * verify-on-return route and the cron do that after Korapay's own record confirms the charge, exactly.
 */
// `provider` / `billing`: tolerated from a cached older app, never read
const schema = z.object({ plan: z.enum(["ai_pro", "ai_max"]), returnTo: z.string().max(200).optional(), region: z.string().max(10).optional(), provider: z.string().max(20).optional(), billing: z.string().max(10).optional() }).strict();

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in first.", login: true }, { status: 401 });
  if (!user.email) return NextResponse.json({ error: "Your account needs an email to subscribe." }, { status: 400 });
  const burst = await aiJobCreateLimiter.limit(`ai-plan-checkout:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many attempts. Try again in a minute." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  const where = africaCheckout(request.headers, parsed.data.region);
  if (!where.ok) return NextResponse.json({ error: where.error, code: where.code }, { status: where.status });

  const settings = await getLandingSettings();
  const plans = settings.frenzAiPlans;
  const plan = plans.plans[parsed.data.plan];
  if (!plans.enabled || !plan.enabled) return NextResponse.json({ error: "That plan isn't available right now." }, { status: 503 });
  // a member on a HIGHER plan has nothing to buy here; the SAME plan paid by the month (Korapay or the wallet) may be paid
  // again — the new month starts when the current one ends
  const current = await getAiSubscription(user.id);
  const monthly = current?.provider === "korapay" || current?.provider === "bachs" || current?.provider === "wallet";
  if (current?.active && (aiPlanRank(current.plan) > aiPlanRank(parsed.data.plan) || (aiPlanRank(current.plan) === aiPlanRank(parsed.data.plan) && !monthly))) {
    return NextResponse.json({ error: `You're already on ${plans.plans[current.plan].label}.`, alreadyOn: current.plan }, { status: 409 });
  }

  const base = SITE_URL || new URL(request.url).origin;
  // only a path on this site may be the return; anything else goes to the usage page
  const returnTo = parsed.data.returnTo && /^\/(?!\/)[A-Za-z0-9\-._~/?#[\]@!$&'()*+,;=%]*$/.test(parsed.data.returnTo) ? parsed.data.returnTo : "/studio/ai/usage";

  // an open checkout for this plan is handed back; one whose outcome was unknown is resolved first — never two at once
  const open = await resolvePlanCheckout(user.id, parsed.data.plan, plans);
  if (open.kind === "reuse") return NextResponse.json({ url: open.url, reused: true });
  if (open.kind === "activated") return NextResponse.json({ error: `You're already on ${plan.label}.`, alreadyOn: parsed.data.plan }, { status: 409 });
  if (open.kind === "held") return NextResponse.json({ error: "Your last payment is still being confirmed. Try again in a few minutes.", code: "PAYMENT_CONFIRMING" }, { status: 409 });

  const out = await openAfricaPlanMonth({
    purpose: "ai_subscription",
    userId: user.id,
    email: user.email,
    plan: parsed.data.plan,
    shownUsdCents: aiPlanShownUsdCents(plan.priceCents, settings.frenzAiCurrency),
    title: `Frenz ${plan.label}`,
    callbackUrl: `${base}${returnTo}${returnTo.includes("?") ? "&" : "?"}ai_plan=${parsed.data.plan}`,
    africaCountry: where.country,
  });
  if (out.ok) {
    console.info("[ai/plans] checkout started", { userId: user.id, plan: parsed.data.plan, provider: out.provider });
    return NextResponse.json({ url: out.url, provider: out.provider });
  }
  /* 🔴 NEVER 502 FROM HERE (2026-09-21): Cloudflare replaces an origin 502 with its own HTML page; 503 passes through. */
  return NextResponse.json({ error: out.error, code: out.code ?? "PAYMENT_PROVIDER" }, { status: out.status });
}
