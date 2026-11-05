import { requireAdminApi } from "@/lib/admin/require-admin";
import { CAMPAIGN_KEY_RE } from "@/lib/notifications/campaigns/registry";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { isAction, transition, updateDraft } from "@/lib/notifications/campaigns/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ key: string }> };

/** PATCH — edit a DRAFT against the version the admin opened (`expectedUpdatedAt`). */
export async function PATCH(request: Request, ctx: Ctx) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const { key } = await ctx.params;
  if (!CAMPAIGN_KEY_RE.test(key)) return bad("No such campaign.", 404);
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const r = await updateDraft(key, body.campaign, body.expectedUpdatedAt, gate.user.id);
  return r.ok ? ok({ campaign: r.value }) : bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
}

/** POST — activate (needs `confirm: true`), pause, resume or archive. Compare-and-set; audited. */
export async function POST(request: Request, ctx: Ctx) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const { key } = await ctx.params;
  if (!CAMPAIGN_KEY_RE.test(key)) return bad("No such campaign.", 404);
  const body = await jsonBody(request);
  if (!body || !isAction(body.action)) return bad("Unknown action.");
  const r = await transition(key, body.action, { expectedUpdatedAt: body.expectedUpdatedAt ?? null, confirm: body.confirm }, gate.user.id);
  return r.ok ? ok({ campaign: r.value }) : bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
}
