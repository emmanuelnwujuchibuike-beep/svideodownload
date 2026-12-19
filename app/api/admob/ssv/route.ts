import { NextResponse } from "next/server";

import { grantFromAdmobSsv } from "@/lib/downloads/app-reward";
import { loadVerifierKeys, verifySsv } from "@/lib/downloads/admob-ssv";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admob/ssv — Google AdMob's server-side verification callback for the app's rewarded ad (0365). Set this URL
 * as the ad unit's SSV callback in AdMob. The app passes the reward session id as custom_data and the member's id as
 * user_id; a callback signed with Google's published key grants that session (admob_ssv). Anything unsigned is 403.
 * Google's own setup ping (no custom_data) answers 200.
 */
export async function GET(request: Request) {
  const raw = new URL(request.url).search;
  let keys;
  try {
    keys = await loadVerifierKeys();
  } catch {
    // Google retries a failed callback: say "try again" rather than "no"
    return new NextResponse(null, { status: 503 });
  }
  const p = verifySsv(raw, keys);
  if (!p) return new NextResponse(null, { status: 403 });
  if (p.customData) await grantFromAdmobSsv(p.customData, p.userId).catch(() => false);
  return new NextResponse(null, { status: 200 });
}
