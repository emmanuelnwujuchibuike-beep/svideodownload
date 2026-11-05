import { after } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { runCampaigns } from "@/lib/notifications/campaigns/runner";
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
  /*
    🔴 SENT ON ACTIVATION, NOT AT THE NEXT HOUR (owner, 2026-11-05: "let all users receive immediately according to their
    account"). Activating or resuming runs the same pass the hourly cron does, right after the reply: every member the
    campaign is due for (their own account — new, inactive band, …) is sent to now, inside the 5-hour gap and their
    local window. The ledger (0322) keeps the hourly run from sending it twice.
  */
  if (r.ok && (body.action === "activate" || body.action === "resume")) {
    after(() => runCampaigns({ budgetMs: 25_000 }).then(() => undefined).catch(() => undefined));
  }
  return r.ok ? ok({ campaign: r.value }) : bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
}
