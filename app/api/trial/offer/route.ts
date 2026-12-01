import { NextResponse } from "next/server";

import { limitRegion } from "@/lib/geo/limit-region";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  The Pro free trial offer for a GUEST (owner 2026-12-01: "anonymous should see the claim free trial everywhere").
  Light on purpose — the Pro cards on the landing and home pages ask it for every signed-out visitor: no session read,
  no payment routing, just "is the trial on in this visitor's country, and on what terms". The country is the DEVICE's
  location first (a VPN cannot change it). Cached in the visitor's own browser for 10 minutes, so one visit is one call.
  A member's personal offer comes from /api/payments/options; tapping the trial as a guest goes to sign-up first.
*/
export async function GET(request: Request) {
  let offer = null;
  try {
    const { getGuestTrialOffer } = await import("@/lib/trial/engine");
    offer = await getGuestTrialOffer(limitRegion(request.headers).country);
  } catch {
    offer = null;
  }
  return NextResponse.json({ proTrial: offer }, { headers: { "Cache-Control": "private, max-age=600" } });
}
