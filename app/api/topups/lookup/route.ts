import { NextResponse } from "next/server";
import { z } from "zod";

import { storeReadLimiter } from "@/lib/rate-limit";
import { getRequestSupabase } from "@/lib/supabase/request-client";
import { isNigerianMobile, NIGERIA_ONLY, normalizeMobile } from "@/lib/topups/dtone-plans";
import { lookupOperators, topupsState } from "@/lib/topups/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "private, no-store" };
const schema = z.object({ mobileNumber: z.string().min(6).max(24) }).strict();

/**
 * POST /api/topups/lookup — which operators serve a phone number (0358). DT One's POST /lookup/mobile-number; its
 * best match comes first, and the member can pick another (a ported number may not be matched correctly).
 */
export async function POST(request: Request) {
  // Website cookie or the native app's Bearer token; either is verified with getUser.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const burst = await storeReadLimiter.limit(`topup-read:${user.id}`);
  if (!burst.success) return NextResponse.json({ error: "Too many requests — wait a moment." }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  const mobile = parsed.success ? normalizeMobile(parsed.data.mobileNumber) : null;
  if (!mobile) return NextResponse.json({ error: "Enter the number with its country code, like +234 803 123 4567." }, { status: 400 });
  if (!isNigerianMobile(mobile)) return NextResponse.json({ error: NIGERIA_ONLY, reason: "country" }, { status: 400 });
  const state = await topupsState();
  if (!state.ok) return NextResponse.json({ error: "Top-ups aren't available right now.", reason: state.reason }, { status: 503 });
  try {
    const operators = await lookupOperators(mobile);
    return NextResponse.json({ mobileNumber: mobile, operators }, { headers: NO_STORE });
  } catch (e) {
    console.warn("[topups] lookup failed", { error: e instanceof Error ? e.message.slice(0, 120) : "unknown" });
    return NextResponse.json({ error: "We couldn't check that number. Check it and try again." }, { status: 502 });
  }
}
