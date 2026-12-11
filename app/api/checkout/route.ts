import { NextResponse } from "next/server";
import { z } from "zod";

import { resolvePlanCheckout } from "@/lib/ai/credits/plan-attempts";
import { openKorapayPlanMonth } from "@/lib/ai/credits/plan-oneoff";
import { getLandingSettings } from "@/lib/landing/settings";
import { getUserPlan, planRank } from "@/lib/monetization/plan";
import { getPricing } from "@/lib/monetization/pricing";
import { displayPriceUsdCents } from "@/lib/payments/plan-compat";
import { africaCheckout } from "@/lib/payments/region";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// `region`: the member's manual pick on the region page (2026-12-11). `provider` / `billing`: tolerated from a cached older app, never read
const schema = z.object({ plan: z.enum(["pro", "business"]), region: z.string().max(10).optional(), provider: z.string().max(20).optional(), billing: z.string().max(10).optional() });

/**
 * Buys a month of Pro / Business for the signed-in user.
 *
 * Owner 2026-12-11: Africa pays with Korapay, ONE month at a time ("monthly one-off"), at the /pricing price converted by
 * Korapay into the member's own currency; the rest of the world pays from the Frenz Coin wallet (crypto,
 * /api/plans/wallet-pay). Paystack and Flutterwave take no new plans. The Africa pick is checked against the device's own
 * location (lib/payments/region.ts). The attempt is written BEFORE Korapay is called, so the webhook, the return check and
 * the 10-minute cron settle it exactly once (lib/ai/credits/plan-attempts.ts).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in first.", login: true }, { status: 401 });
  }
  if (!user.email) {
    return NextResponse.json({ error: "Your account needs an email to subscribe." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a valid plan." }, { status: 400 });
  }
  const planId = parsed.data.plan;
  const where = africaCheckout(request.headers, parsed.data.region);
  if (!where.ok) return NextResponse.json({ error: where.error, code: where.code }, { status: where.status });

  // a member on a higher plan has nothing to buy; the SAME plan paid by the month (Korapay or the wallet) may be paid again
  const { data: currentRow } = await createAdminClient().from("subscriptions").select("provider").eq("user_id", user.id).maybeSingle();
  const monthly = (currentRow as { provider?: string | null } | null)?.provider === "korapay" || (currentRow as { provider?: string | null } | null)?.provider === "wallet";
  const rank = planRank(await getUserPlan(user.id));
  if (rank > planRank(planId) || (rank === planRank(planId) && !monthly)) {
    return NextResponse.json({ error: "You're already on this plan.", alreadyOn: planId }, { status: 409 });
  }
  const settings = await getLandingSettings();
  // one intent, one checkout: an open attempt is handed back; one that might be paid holds a second
  const open = await resolvePlanCheckout(user.id, planId, settings.frenzAiPlans);
  if (open.kind === "reuse") return NextResponse.json({ url: open.url, reused: true });
  if (open.kind === "activated") return NextResponse.json({ error: "You're already on this plan.", alreadyOn: planId }, { status: 409 });
  if (open.kind === "held") return NextResponse.json({ error: "Your last payment is still being confirmed. Try again in a few minutes.", code: "PAYMENT_CONFIRMING" }, { status: 409 });

  const base = SITE_URL || new URL(request.url).origin;
  // the price members are SHOWN on /pricing (a plain $ amount) — the only amount ever charged
  const pricing = await getPricing();
  const out = await openKorapayPlanMonth({
    purpose: "site_subscription",
    userId: user.id,
    email: user.email,
    plan: planId,
    shownUsdCents: displayPriceUsdCents(pricing[planId].price),
    title: planId === "pro" ? "Frenz Pro" : "Frenz Business",
    callbackUrl: `${base}/account?upgraded=1`,
    africaCountry: where.country,
  });
  if (out.ok) return NextResponse.json({ url: out.url, provider: out.provider });
  return NextResponse.json({ error: out.error, code: out.code ?? "PAYMENT_PROVIDER" }, { status: out.status });
}
