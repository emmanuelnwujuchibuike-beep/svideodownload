import { NextResponse } from "next/server";
import { z } from "zod";

import { creatorOptIn, setCreatorOptIn } from "@/lib/exclusive-affiliate/server";
import { trackLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/exclusive-affiliate/opt-in — the SESSION creator lets other approved affiliates promote their Exclusive (D1).
 * Off by default. It changes nothing about what the creator earns: affiliate commissions are paid by Frenz, on top.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const out = await creatorOptIn(user.id);
  return out.ok ? NextResponse.json(out, { headers: { "cache-control": "private, no-store" } }) : NextResponse.json({ error: out.error }, { status: out.status });
}

const body = z.object({ optedIn: z.boolean() }).strict();

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });
  const { success } = await trackLimiter.limit(`xaff-optin:${user.id}`);
  if (!success) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const out = await setCreatorOptIn(user.id, parsed.data.optedIn);
  return out.ok ? NextResponse.json(out) : NextResponse.json({ error: out.error }, { status: out.status });
}
