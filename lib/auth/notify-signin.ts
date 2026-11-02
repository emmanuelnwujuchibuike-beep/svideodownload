import type { User } from "@supabase/supabase-js";

import { geoFromHeaders, parseUA } from "@/lib/analytics/enrich";
import { notifyAdminsOfSignIn } from "@/lib/analytics/signin-alert";
import { getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";

/** Set after an alert so a re-mount or a second call within the hour never spams. */
export const SIGNIN_NOTIFIED_COOKIE = "frenz_signin_notified";

export function alreadyNotified(cookieHeader: string | null): boolean {
  return new RegExp(`(?:^|;\\s*)${SIGNIN_NOTIFIED_COOKIE}=1`).test(cookieHeader ?? "");
}

/**
 * Alert every admin (push + email) that `user` just signed in, with their
 * profile, plan, geo and device. Shared by the in-page sign-ins
 * (POST /api/auth/notify-signin) and the redirect sign-ins that finish on
 * /auth/callback (Google, email links) — those never run the page's code.
 * Throws on failure; callers treat it as best-effort.
 */
export async function alertAdminsOfSignIn(user: User, headers: Headers): Promise<void> {
  const db = createAdminClient();
  const { data: profile } = await db.from("profiles").select("handle, display_name").eq("id", user.id).maybeSingle();
  const plan = await getUserPlan(user.id);
  const geo = geoFromHeaders(headers);
  const ua = parseUA(headers.get("user-agent"));
  const name = (profile?.display_name as string) || (profile?.handle ? `@${profile.handle as string}` : user.email || "A user");

  await notifyAdminsOfSignIn({
    name,
    handle: (profile?.handle as string | null) ?? null,
    email: user.email ?? null,
    plan,
    country: geo.country,
    city: geo.city,
    device: ua.device,
    browser: ua.browser,
    os: ua.os,
    when: new Date().toUTCString(),
  });
}
