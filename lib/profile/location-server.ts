import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { locationLabel, mayViewLocation, type LocationVisibility } from "./location";

/**
 * The location line a viewer may see on a profile (0344) — or null: none set, not theirs to see, or the table not there yet.
 * One small read by primary key with the service role; the visibility rule is applied here, never left to the browser.
 */
export async function visibleLocation(profileId: string, viewer: { isSelf: boolean; viewerId: string | null }): Promise<string | null> {
  try {
    const db = createAdminClient();
    const { data, error } = await db.from("member_locations").select("country_code, city, visibility").eq("user_id", profileId).maybeSingle();
    if (error || !data) return null;
    const r = data as { country_code: string | null; city: string | null; visibility: LocationVisibility | "followers" };
    const vis: LocationVisibility = r.visibility === "followers" ? "friends" : r.visibility;
    // Friends (0350): asked only when that is the rule — one row by its key (user_low < user_high)
    let isFriend = false;
    if (vis === "friends" && viewer.viewerId && !viewer.isSelf) {
      const [low, high] = viewer.viewerId < profileId ? [viewer.viewerId, profileId] : [profileId, viewer.viewerId];
      const f = await db.from("friendships").select("user_low").eq("user_low", low).eq("user_high", high).maybeSingle();
      isFriend = !f.error && !!f.data;
    }
    return mayViewLocation(vis, { isSelf: viewer.isSelf, isFriend }) ? locationLabel({ countryCode: r.country_code, city: r.city }) : null;
  } catch {
    return null;
  }
}
