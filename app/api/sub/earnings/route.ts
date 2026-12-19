import { NextResponse } from "next/server";

import { subConfig, subEarnings } from "@/lib/sub/server";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — the signed-in creator's own SUB balance, history and the withdrawal rules. Never anyone else's. */
export async function GET(request: Request) {
  // website cookie or the app's Bearer token
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const [earnings, cfg] = await Promise.all([subEarnings(user.id), subConfig()]);
  return NextResponse.json(
    { earnings, rules: { withdrawalsEnabled: cfg.withdrawalsEnabled, withdrawalFeePercent: cfg.withdrawalFeePercent, minWithdrawalCents: cfg.minWithdrawalCents, flatFees: cfg.flatFees, autoPayout: cfg.autoPayout, requireQualification: cfg.requireQualification } },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
