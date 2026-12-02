import { requireAdminApi } from "@/lib/admin/require-admin";
import { bad, ok } from "@/lib/notifications/campaigns/http";
import { stopAllCampaigns } from "@/lib/notifications/campaigns/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/notification-campaigns/stop-all — pause EVERY active push and email campaign at once (owner, 2026-12-02: "make a
 * way admin can stop an email and push campaign"). Nothing more is sent from the next run on; each can be resumed on its own.
 */
export async function POST() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const r = await stopAllCampaigns(gate.user.id);
  return r.ok ? ok(r.value) : bad(r.error, r.status);
}
