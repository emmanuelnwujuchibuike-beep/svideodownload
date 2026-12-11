import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { locationLabel, mayViewLocation, type LocationVisibility } from "./location";

/**
 * The location line a viewer may see on a profile (0344) — or null: none set, not theirs to see, or the table not there yet.
 * One small read by primary key with the service role; the visibility rule is applied here, never left to the browser.
 */
export async function visibleLocation(profileId: string, viewer: { isSelf: boolean; follows: boolean }): Promise<string | null> {
  try {
    const { data, error } = await createAdminClient().from("member_locations").select("country_code, city, visibility").eq("user_id", profileId).maybeSingle();
    if (error || !data) return null;
    const r = data as { country_code: string | null; city: string | null; visibility: LocationVisibility };
    return mayViewLocation(r.visibility, viewer) ? locationLabel({ countryCode: r.country_code, city: r.city }) : null;
  } catch {
    return null;
  }
}
