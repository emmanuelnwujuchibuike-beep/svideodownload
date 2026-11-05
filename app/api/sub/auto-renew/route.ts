import { NextResponse } from "next/server";
import { z } from "zod";

import { trackLimiter } from "@/lib/rate-limit";
import { setSubAutoRenew } from "@/lib/sub/wallet-pay";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({ creatorId: z.string().uuid(), enabled: z.boolean() }).strict();

/** POST /api/sub/auto-renew — the member's "renew from my wallet" switch for one creator (0320). Moves no money. */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Please sign in." }, { status: 401 });
  const { success } = await trackLimiter.limit(`sub-autorenew:${user.id}`);
  if (!success) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const out = await setSubAutoRenew(user.id, parsed.data.creatorId, parsed.data.enabled);
  if (!out.ok) return NextResponse.json({ ok: false, error: out.error }, { status: out.status });
  return NextResponse.json({ ok: true, enabled: parsed.data.enabled });
}
