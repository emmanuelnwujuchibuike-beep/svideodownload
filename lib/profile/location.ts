import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";

/**
 * A member's country and city (migration 0344, owner 2026-12-10) — asked at sign-up (skippable), changed on the Privacy
 * page, shown on the profile to whoever `visibility` allows. Pure and client-safe; the server read is location-server.ts.
 */
// 0350 (owner 2026-12-12): Only me, Friends, Everyone — Friends in the place 0344 gave Followers
export const LOCATION_VISIBILITIES = ["public", "friends", "private"] as const;
export type LocationVisibility = (typeof LOCATION_VISIBILITIES)[number];
export const LOCATION_VISIBILITY_LABELS: Record<LocationVisibility, string> = { public: "Everyone", friends: "Friends", private: "Only me" };

export interface MemberLocation {
  countryCode: string | null;
  city: string | null;
  visibility: LocationVisibility;
}

/** Clean what a browser sent: a known country code, a short city, a known visibility. Null = not acceptable. */
export function cleanLocation(raw: unknown): MemberLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const cc = typeof r.countryCode === "string" && r.countryCode ? r.countryCode.trim().toUpperCase() : null;
  if (cc !== null && !COUNTRY_CODES.includes(cc)) return null;
  const cityRaw = typeof r.city === "string" ? r.city.trim().replace(/\s+/g, " ") : "";
  // eslint-disable-next-line no-control-regex -- refuse control characters
  if (cityRaw.length > 60 || /[\u0000-\u001f<>]/.test(cityRaw)) return null;
  // an app still open from before 0350 may send "followers": that choice is "friends" now
  const vis = r.visibility === undefined ? "public" : r.visibility === "followers" ? "friends" : r.visibility;
  if (!LOCATION_VISIBILITIES.includes(vis as LocationVisibility)) return null;
  return { countryCode: cc, city: cityRaw || null, visibility: vis as LocationVisibility };
}

/** "Lagos, Nigeria" / "Nigeria" / null. */
export function locationLabel(l: Pick<MemberLocation, "countryCode" | "city"> | null): string | null {
  if (!l) return null;
  const country = l.countryCode ? countryName(l.countryCode) : null;
  return [l.city, country].filter(Boolean).join(", ") || null;
}

/** Whether a viewer may see it: everyone (public), friends (friends), only the member (private). */
export function mayViewLocation(vis: LocationVisibility, viewer: { isSelf: boolean; isFriend: boolean }): boolean {
  if (viewer.isSelf) return true;
  if (vis === "public") return true;
  if (vis === "friends") return viewer.isFriend;
  return false;
}
