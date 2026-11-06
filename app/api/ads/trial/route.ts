import { advertiserRoute } from "@/lib/ads-platform/advertiser-route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/ads/trial — may this signed-in member have the free first-campaign credit (migration 0325)?
 *
 * Reads only: the credit is reserved at submit (`ad_trial_apply`) and re-checked when it is used, so this answer is a
 * promise to explain, never a permission. A database without 0325 answers "not eligible".
 */
export function GET(request: Request) {
  return advertiserRoute(request, async ({ db, userId }) => {
    const { data, error } = await db.rpc("ad_trial_status", { p_user: userId });
    if (error || !data || typeof data !== "object") return { eligible: false, creditCents: 0, reason: "unavailable" };
    const d = data as { eligible?: boolean; credit_minor?: number; reason?: string };
    return { eligible: d.eligible === true, creditCents: Number(d.credit_minor ?? 0), reason: d.reason ?? null };
  });
}
