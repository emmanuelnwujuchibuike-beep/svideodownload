import { requireAdminApi } from "@/lib/admin/require-admin";
import { sendInstantEmail } from "@/lib/email/admin-send";
import { InstantEmailInput } from "@/lib/email/admin-send-input";
import { bad, jsonBody, ok } from "@/lib/notifications/campaigns/http";
import { recordConfigChangeStrict } from "@/lib/platform/config-audit";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A send to every member runs here, batch after batch — lib/email/admin-send.ts stops starting batches at 250 s. */
export const maxDuration = 300;

/** GET — how many members have an email on file (the composer shows it before "Send to all"). */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const { count, error } = await createAdminClient().from("profiles").select("id", { count: "exact", head: true }).not("email", "is", null);
  return ok({ withEmail: error ? null : (count ?? 0) });
}

/**
 * POST — the admin's instant email (owner, 2026-11-28): to all members, picked members or one member/address, from
 * any @frenzsave.com sender, sent NOW. Written to the audit log first: a send that cannot be audited does not happen.
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const body = await jsonBody(request);
  if (!body) return bad("Bad request");
  const parsed = InstantEmailInput.safeParse(body);
  if (!parsed.success) return bad(parsed.error.issues[0]?.message ?? "Check the email and try again.", 400, { issues: parsed.error.issues.slice(0, 5) });
  const input = parsed.data;

  const a = input.audience;
  const audited = await recordConfigChangeStrict({
    actorId: gate.user.id,
    surface: "notification_campaigns",
    targetId: input.sendId,
    action: "email.instant",
    before: null,
    after: { mode: a.mode, picked: a.mode === "members" ? a.userIds.length : undefined, from: `${input.from.local}@frenzsave.com`, subject: input.subject },
  });
  if (!audited) return bad("The send could not be audited, so nothing was sent.", 503);

  const result = await sendInstantEmail(input, startedAt);
  console.info("[admin/email] instant", { adminId: gate.user.id, sendId: input.sendId, mode: a.mode, sent: result.sent, failed: result.failed, optedOut: result.optedOut, notStarted: result.notStarted });
  return result.ok ? ok(result) : bad(result.error ?? "Nothing was sent.", 502, { result });
}
