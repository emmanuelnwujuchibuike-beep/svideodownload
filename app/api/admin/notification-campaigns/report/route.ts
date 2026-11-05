import { requireAdminApi } from "@/lib/admin/require-admin";
import { campaignDeliveryReport } from "@/lib/notifications/campaigns/delivery-report";
import { bad, ok } from "@/lib/notifications/campaigns/http";
import { CAMPAIGN_KEY_RE } from "@/lib/notifications/campaigns/registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?days=30&campaign=key — delivery and clicks per campaign and channel, from the ledger. Aggregates only. */
export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const url = new URL(request.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days") ?? 30) || 30, 1), 180);
  const campaign = url.searchParams.get("campaign") ?? undefined;
  if (campaign && !CAMPAIGN_KEY_RE.test(campaign)) return bad("No such campaign.", 404);
  const report = await campaignDeliveryReport({ since: new Date(Date.now() - days * 86_400_000), campaign });
  return ok({ days, report });
}
