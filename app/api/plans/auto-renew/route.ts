import { NextResponse } from "next/server";
import { z } from "zod";

import { planAutoRenewals, setPlanAutoRenew } from "@/lib/plans/wallet-plans";
import { trackLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ target: z.enum(["ai_plan", "site_plan"]), enabled: z.boolean() }).strict();

/** GET — the member's "renew from my wallet" switches for plans. POST — set one (0321). Moves no money. */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  return NextResponse.json({ ok: true, autoRenew: await planAutoRenewals(user.id) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const { success } = await trackLimiter.limit(`plan-autorenew:${user.id}`);
  if (!success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const out = await setPlanAutoRenew(user.id, parsed.data.target, parsed.data.enabled);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({ ok: true });
}
