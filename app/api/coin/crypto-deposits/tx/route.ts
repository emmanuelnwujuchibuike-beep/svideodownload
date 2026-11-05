import { NextResponse } from "next/server";
import { z } from "zod";

import { submitCryptoDepositTx } from "@/lib/crypto/deposits";
import { aiJobCreateLimiter } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ reference: z.string().max(80), txHash: z.string().max(200) }).strict();

/**
 * POST /api/coin/crypto-deposits/tx — the transaction hash for the member's OWN open crypto deposit (0319). Validated
 * and normalised for the deposit's chain; a transaction already linked to a deposit on that chain is refused. Credits
 * nothing: it puts the deposit in front of an admin.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await aiJobCreateLimiter.limit(`coin-crypto-tx:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const out = await submitCryptoDepositTx({ userId: user.id, reference: parsed.data.reference, txHash: parsed.data.txHash });
  if (!out.ok) return NextResponse.json({ error: out.error, reason: out.reason }, { status: out.status });
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
