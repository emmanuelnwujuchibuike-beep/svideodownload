import { requireAdminApi } from "@/lib/admin/require-admin";
import { estimateAudience } from "@/lib/notifications/campaigns/audience";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { resolveCampaign } from "@/lib/notifications/campaigns/resolve";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST — how many members a campaign would reach now, from `{ key }` (a saved campaign) or `{ campaign }` (the form,
 * unsaved). READS ONLY: nothing is sent, nothing is written to the ledger. Counts, never who.
 */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const db = createAdminClient();
  const r = await resolveCampaign(db, body);
  if (!r.ok) return bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
  if (r.def.trigger.type === "chat_unread") return bad("The chat reminder is decided per conversation, so it has no member audience to estimate.");
  return ok({ estimate: await estimateAudience(db, r.def, new Date()) });
}
