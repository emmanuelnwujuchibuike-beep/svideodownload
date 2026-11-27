import "server-only";

import { devicesOf, subjectOf, type PersonRef } from "@/lib/admin/person";
import { forgetBans } from "@/lib/security/app-bans";
import { moderate } from "@/lib/social/moderation";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Banning ANYONE from the admin people pages — a member or an anonymous visitor (owner, 2026-11-27: "device IP for
 * banning just like how the app ratings banning does … banning for all users including anonymous users").
 *
 * The same ban the rating uses (lib/security/rating-bans.ts, app_bans 0267) and the same check on every fetch
 * (lib/security/app-bans.ts): it matches the account, any device id, any fingerprint, and a network address ONLY
 * together with the same browser — never an address alone, because a whole carrier can share one.
 *
 * What a ban here carries is everything visitor_devices (0329) saw the person with: one app_bans row per device /
 * address / browser they used, all stamped with `subject` ("user:<id>" / "visitor:<id>") so the ban shows on the
 * person and is lifted as one. A member's account is also suspended through the audited moderation path, as the
 * rating ban does. An administrator cannot be banned from here.
 */

type Result = { ok: true; rows: number } | { ok: false; status: number; error: string };

export async function banPerson(ref: PersonRef, adminId: string, reason: string | null): Promise<Result> {
  const db = createAdminClient();
  const subject = subjectOf(ref);

  // the member behind it: the user, or the member an anonymous visitor turned out to be
  let userId: string | null = ref.kind === "user" ? ref.id : null;
  if (!userId) {
    const { data } = await db.from("analytics_events").select("user_id").eq("visitor_id", ref.id).not("user_id", "is", null).limit(1);
    userId = ((data ?? [])[0] as { user_id: string } | undefined)?.user_id ?? null;
  }
  if (userId) {
    const { data: prof } = await db.from("profiles").select("is_admin, role").eq("id", userId).maybeSingle();
    const p = prof as { is_admin: boolean | null; role: string | null } | null;
    if (p?.is_admin || p?.role === "admin") return { ok: false, status: 409, error: "That is an administrator account — it can't be banned from here." };
  }

  const visitorIds = ref.kind === "visitor" ? [ref.id] : await (async () => {
    const { data } = await db.from("visitor_devices").select("visitor_id").eq("user_id", ref.id).limit(200);
    return [...new Set(((data ?? []) as { visitor_id: string }[]).map((r) => r.visitor_id))];
  })();
  const { devices, ready } = await devicesOf(db, ref, visitorIds);
  if (!ready && !userId) return { ok: false, status: 503, error: "Device details arrive with migration 0329 — apply it, then ban." };

  // one row per distinct device / address / browser — a row must identify SOMETHING the fetch check can match
  const seen = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  for (const d of devices) {
    const key = [d.deviceId, d.fingerprint, d.ip, d.userAgent].join("|");
    if (seen.has(key) || (!d.deviceId && !d.fingerprint && !(d.ip && d.userAgent))) continue;
    seen.add(key);
    rows.push({ subject, user_id: userId, device_id: d.deviceId, fingerprint: d.fingerprint, ip: d.ip, user_agent: d.userAgent, reason, banned_by: adminId });
  }
  if (userId) rows.push({ subject, user_id: userId, reason, banned_by: adminId });
  if (!rows.length) return { ok: false, status: 409, error: "Nothing to ban this visitor by yet — no device details have been recorded for them." };

  const { error } = await db.from("app_bans").insert(rows.slice(0, 200));
  if (error) {
    return /subject|column/i.test(error.message)
      ? { ok: false, status: 503, error: "Banning from here arrives with migration 0329 — apply it, then ban." }
      : { ok: false, status: 500, error: "Couldn't save the ban." };
  }
  if (userId) {
    const res = await moderate("user", userId, "suspend", adminId, reason ? `Admin ban: ${reason}` : "Admin ban");
    if (!res.ok && res.status !== 409) return { ok: false, status: 500, error: "The devices are banned, but the account couldn't be suspended. Try again." };
  }
  forgetBans();
  return { ok: true, rows: rows.length };
}

export async function unbanPerson(ref: PersonRef, adminId: string): Promise<Result> {
  const db = createAdminClient();
  const { data: bans, error } = await db.from("app_bans").select("id, user_id").eq("subject", subjectOf(ref)).is("lifted_at", null);
  if (error) return { ok: false, status: 500, error: "Couldn't read the ban." };
  if (!bans?.length) return { ok: true, rows: 0 };
  const { error: liftError } = await db.from("app_bans").update({ lifted_at: new Date().toISOString(), lifted_by: adminId }).in("id", bans.map((b) => b.id as string));
  if (liftError) return { ok: false, status: 500, error: "Couldn't lift the ban." };
  for (const userId of new Set(bans.map((b) => b.user_id as string | null).filter((u): u is string => !!u))) {
    await moderate("user", userId, "unsuspend", adminId, "Admin ban lifted");
  }
  forgetBans();
  return { ok: true, rows: bans.length };
}
