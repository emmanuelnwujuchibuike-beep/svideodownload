import { advertiserRoute } from "@/lib/ads-platform/advertiser-route";
import { loadReferralSummary } from "@/lib/ads-platform/referrals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ads/referral — the signed-in member's link for businesses and what it has earned (0325), for the ads page
 * (owner, 2026-11-27: "this ad affiliate link and card shouldn't be in the creator lounge page, it should be in the ad
 * page"). `{ referral: null }` while the programme is off or before 0325 — the card is then simply not there.
 */
export async function GET(request: Request) {
  return advertiserRoute(request, async ({ db, userId }) => ({ referral: await loadReferralSummary(db, userId) }));
}
