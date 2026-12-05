import { createAdminClient } from "@/lib/supabase/admin";

import { cleanMonthlyUsers, MONTHLY_USERS_KEY } from "./monthly-users-line";

export * from "./monthly-users-line";

/**
 * "Over ___ users monthly" on ad.frenzsave.com (owner, 2026-12-05: "remove this section … and only use a one word of over
 * ____ number (numbers can be set by admin to update each time users increases across all ecosystem) of users monthly").
 *
 * One number the admin sets (Admin → Ads → Monthly users), kept in the `settings` table under its own key. 0 = not set:
 * the line is not shown at all.
 */

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

/** The admin's number (0 when unset or unreadable — the page then shows nothing). */
export async function getMonthlyUsers(): Promise<number> {
  if (!hasSupabase) return 0;
  try {
    const { data } = await createAdminClient().from("settings").select("value").eq("key", MONTHLY_USERS_KEY).maybeSingle();
    const v = data?.value as { users?: unknown } | null | undefined;
    return cleanMonthlyUsers(v?.users);
  } catch {
    return 0;
  }
}

export async function setMonthlyUsers(users: number): Promise<number> {
  const clean = cleanMonthlyUsers(users);
  const { error } = await createAdminClient()
    .from("settings")
    .upsert({ key: MONTHLY_USERS_KEY, value: { users: clean } }, { onConflict: "key" });
  if (error) throw error;
  return clean;
}
