import { requireAdminApi } from "@/lib/admin/require-admin";
import { renderMemberEmail } from "@/lib/email/member-email";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { resolveCampaign } from "@/lib/notifications/campaigns/resolve";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST — the push and the email exactly as a member would get them, rendered and NOT sent. */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const r = await resolveCampaign(createAdminClient(), body);
  if (!r.ok) return bad(r.error, r.status, r.issues ? { issues: r.issues } : {});
  const e = r.def.copy.email;
  const mail = renderMemberEmail("member@example.com", { subject: e.subject, heading: e.heading, intro: e.intro, ctaLabel: e.ctaLabel, ctaPath: e.ctaPath, image: r.image, settingsPath: "/account/notifications" }, r.def.emailKind);
  return ok({ channels: r.def.channels, push: r.def.copy.push, email: { subject: mail.subject, html: mail.html, text: mail.text } });
}
