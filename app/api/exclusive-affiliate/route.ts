import { NextResponse } from "next/server";
import { z } from "zod";

import type { ExclusiveAffiliateConfig } from "@/lib/exclusive-affiliate/config";
import { affiliateSummary, applyForAffiliate, myAffiliate } from "@/lib/exclusive-affiliate/server";
import { trackLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };

/**
 * /api/exclusive-affiliate — the Exclusive affiliate programme, for the SESSION member only (no member id is accepted).
 *   GET   their application / affiliate status, terms, link and (when approved) their figures
 *   POST  { channels, audience?, pitch?, acceptTerms: true } — apply (D6: anyone; an admin approves)
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const me = await myAffiliate(user.id);
  if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status, headers: NO_STORE });
  const summary = me.affiliate?.status === "approved" || me.affiliate?.status === "suspended" ? await affiliateSummary(user.id) : null;
  return NextResponse.json({ affiliate: me.affiliate, config: publicTerms(me.config), summary: summary?.ok ? summary.summary : null }, { headers: NO_STORE });
}

const body = z
  .object({
    channels: z.string().trim().min(3).max(300),
    audience: z.string().trim().max(120).nullable().optional(),
    pitch: z.string().trim().max(1000).nullable().optional(),
    acceptTerms: z.literal(true),
  })
  .strict();

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to apply." }, { status: 401 });
  const { success } = await trackLimiter.limit(`xaff-apply:${user.id}`);
  if (!success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Tell us where you'll share your links and accept the terms." }, { status: 400 });
  const out = await applyForAffiliate(user.id, { channels: parsed.data.channels, audience: parsed.data.audience ?? null, pitch: parsed.data.pitch ?? null });
  return out.ok ? NextResponse.json(out, { headers: NO_STORE }) : NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status, headers: NO_STORE });
}

/** What a member may know about the programme: the default terms and the windows. Nothing internal. */
export type PublicTerms = Omit<ExclusiveAffiliateConfig, "burstPerHour">;
function publicTerms(c: ExclusiveAffiliateConfig): PublicTerms {
  return { enabled: c.enabled, rateBp: c.rateBp, basis: c.basis, fixedCents: c.fixedCents, subsequentPurchases: c.subsequentPurchases, attributionDays: c.attributionDays, holdDays: c.holdDays, minTransactionCents: c.minTransactionCents, payoutMinCents: c.payoutMinCents };
}
