import { requireAdminApi } from "@/lib/admin/require-admin";
import { ACTIVATION_RULES, AUDIENCE_META, AUDIENCES, CAMPAIGN_TYPES, TYPE_META } from "@/lib/notifications/campaigns/custom";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { createDraft, listCampaigns } from "@/lib/notifications/campaigns/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — every campaign (stored rows + the built-in ones), and the choices the editor offers. */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const r = await listCampaigns();
  if (!r.ok) return bad(r.error, r.status);
  return ok({
    campaigns: r.value,
    types: CAMPAIGN_TYPES.map((t) => ({ id: t, label: TYPE_META[t].label })),
    audiences: AUDIENCES.map((a) => ({ id: a, label: AUDIENCE_META[a].label })),
    rules: ACTIVATION_RULES,
  });
}

/** POST — create a DRAFT. Validated on the server; audited. Never active on creation. */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const r = await createDraft(body.campaign, gate.user.id);
  return r.ok ? ok({ campaign: r.value }) : bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
}
