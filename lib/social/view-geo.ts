import { visitorLocation } from "@/lib/geo/visitor-location";

/**
 * Creator analytics (0297): where a view came from — a country code and a city name, nothing finer, and never the IP
 * (lib/geo/visitor-location.ts: the visitor's real place, never Cloudflare's server). Missing or malformed headers give
 * nulls: such a view is simply not counted in Top locations.
 */
export function viewGeo(headers: Headers): { country: string | null; city: string | null } {
  const { country, city } = visitorLocation(headers);
  return { country, city };
}
