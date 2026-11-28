import { NextResponse } from "next/server";
import { z } from "zod";

import { trackEvent } from "@/lib/analytics/events";
import { getAdminUser } from "@/lib/admin/guard";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().email(),
  plan: z.enum(["free", "pro", "business"]),
});

/**
 * Admin-only: manually grant or remove a plan for a user by email. Creates a
 * `provider: 'manual'` subscription row so getUserPlan() reflects it immediately.
 * Note: this does NOT cancel a real Paystack subscription — use it for comps,
 * support, and manual grants.
 */
export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Provide a valid email and plan." }, { status: 400 });
  }

  const { email, plan } = parsed.data;
  const db = createAdminClient();

  const { data: profile, error: lookupError } = await db
    .from("profiles")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  if (lookupError) {
    return NextResponse.json(
      { error: `Lookup failed: ${lookupError.message}` },
      { status: 500 },
    );
  }
  if (!profile) {
    return NextResponse.json(
      { error: "No user found with that email — they must have signed in at least once." },
      { status: 404 },
    );
  }
  const userId = profile.id as string;

  const active = plan !== "free";
  /*
    🔴 A MANUAL GRANT IS ONE MONTH, AND RENEWS LIKE THE MEMBER'S OWN SUBSCRIPTION (owner, 2026-11-28: "manual admin
    should have a monthly and renew with the previous card sub method"). Before, a manual grant never expired.
    · The member already has a Paystack card subscription (subscription_ref): the row stays a Paystack row, so the
      card's next charge renews it through the webhook exactly as before; this grant covers the month until then.
    · No card subscription: a "manual" month that simply ends (lib/monetization/plan.ts).
  */
  const { data: heldRow } = await db.from("subscriptions").select("provider, subscription_ref").eq("user_id", userId).maybeSingle();
  const held = heldRow as { provider?: string | null; subscription_ref?: string | null } | null;
  const renewsByCard = active && held?.provider === "paystack" && !!held.subscription_ref;
  const monthEnd = new Date();
  monthEnd.setUTCMonth(monthEnd.getUTCMonth() + 1);
  const { error } = await db.from("subscriptions").upsert(
    {
      user_id: userId,
      plan: active ? plan : "free",
      status: active ? "active" : "canceled",
      provider: renewsByCard ? "paystack" : "manual",
      current_period_end: active ? monthEnd.toISOString() : null,
      // a card subscription renews; a manual month ends at its date
      cancel_at_period_end: active ? !renewsByCard : false,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) {
    // Surface the real reason (admin-only). Usually "column ... does not exist"
    // when migration 0004 hasn't been (re-)run yet.
    return NextResponse.json(
      { error: `Couldn't update the plan: ${error.message}` },
      { status: 500 },
    );
  }

  await db.from("profiles").update({ role: active ? "pro" : "user" }).eq("id", userId);

  trackEvent(active ? "subscribe" : "subscribe_cancel", {
    userId,
    metadata: { plan, source: "admin_manual", by: admin.email },
  });

  return NextResponse.json({ ok: true, email, plan, periodEnd: active ? monthEnd.toISOString() : null, renewsByCard });
}
