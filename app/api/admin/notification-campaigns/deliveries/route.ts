import { requireAdminApi } from "@/lib/admin/require-admin";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { CAMPAIGN_KEY_RE } from "@/lib/notifications/campaigns/registry";
import { listForReview, markReviewed, retryProven } from "@/lib/notifications/campaigns/review";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET ?campaign=key — the sends waiting for a human: unverified, or proven not delivered with retries used up. */
export async function GET(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const campaign = new URL(request.url).searchParams.get("campaign") ?? undefined;
  if (campaign && !CAMPAIGN_KEY_RE.test(campaign)) return bad("No such campaign.", 404);
  const r = await listForReview(undefined, { campaign });
  return r.error ? bad("The records could not be read.", 503) : ok({ items: r.items });
}

/** POST `{ action: "review", id, note }` or `{ action: "retry", id }` — audited; a retry only for a proven non-delivery. */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const r = body.action === "review" ? await markReviewed(body.id, body.note, gate.user.id) : body.action === "retry" ? await retryProven(body.id, gate.user.id) : null;
  if (!r) return bad("Unknown action.");
  return r.ok ? ok({ ok: true }) : bad(r.error, r.status);
}
