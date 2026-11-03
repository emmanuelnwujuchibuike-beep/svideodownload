import { requireAdminApi } from "@/lib/admin/require-admin";
import { sendAdminTestEmail } from "@/lib/email/member-email";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { resolveCampaign } from "@/lib/notifications/campaigns/resolve";
import { recordConfigChangeStrict } from "@/lib/platform/config-audit";
import { sendPushToUser } from "@/lib/push/web-push";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Test sends per administrator per window. */
const TEST_LIMIT = 5;
const TEST_WINDOW_MS = 10 * 60_000;

/**
 * POST `{ key | campaign, channel }` — send the campaign to the ADMINISTRATOR THEMSELVES: their own verified address,
 * or their own devices. Never to anyone else (no recipient is read from the request), never in the ledger, never in the
 * analytics, never a Notification Center row. Rate-limited per admin from the audit log, which every test send is
 * written to first, so a send that cannot be audited does not happen.
 */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const channel = body.channel;
  if (channel !== "push" && channel !== "email") return bad("Pick push or email.");
  const db = createAdminClient();
  const r = await resolveCampaign(db, body);
  if (!r.ok) return bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
  if (!r.def.channels.includes(channel)) return bad(`This campaign does not use ${channel}.`);

  const since = new Date(Date.now() - TEST_WINDOW_MS).toISOString();
  const { data: recent, error } = await db
    .from("config_audit_log")
    .select("id")
    .eq("surface", "notification_campaigns")
    .eq("action", "campaign.test")
    .eq("actor_id", gate.user.id)
    .gte("created_at", since)
    .limit(TEST_LIMIT + 1);
  if (error) return bad("The test limit could not be checked, so nothing was sent.", 503);
  if (((recent ?? []) as unknown[]).length >= TEST_LIMIT) return bad(`At most ${TEST_LIMIT} test sends every 10 minutes.`, 429);

  const verified = !!gate.user.email && !!(gate.user.email_confirmed_at ?? gate.user.confirmed_at);
  if (channel === "email" && !verified) return bad("Your own email address is not verified, so no test email can be sent.", 409);
  const audited = await recordConfigChangeStrict({ actorId: gate.user.id, surface: "notification_campaigns", targetId: r.def.key, action: "campaign.test", before: null, after: { channel } });
  if (!audited) return bad("The test could not be audited, so nothing was sent.", 503);

  if (channel === "email") {
    const e = r.def.copy.email;
    const outcome = await sendAdminTestEmail(
      gate.user.email!,
      { subject: e.subject, heading: e.heading, intro: e.intro, ctaLabel: e.ctaLabel, ctaPath: e.ctaPath, image: r.image, settingsPath: "/account/notifications" },
      r.def.emailKind,
    );
    return ok({ channel, outcome });
  }
  const p = r.def.copy.push;
  // `force`: shown even while the dashboard is open in front of them (a test push the tester cannot see proves nothing)
  const res = await sendPushToUser(gate.user.id, { title: `[TEST] ${p.title}`, body: p.body, url: p.url, tag: `campaign-test:${r.def.key}`, force: true }).catch(() => null);
  return ok({ channel, outcome: !res ? "failed" : res.accepted > 0 ? "sent" : res.devices === 0 ? "no_device" : "failed", devices: res?.devices ?? 0 });
}
