/**
 * Location targeting (owner, 2026-11-06; migration 0325). Pure and client-safe: the wizard, the draft route, the serving
 * engine and the tests share these rules.
 *
 * A campaign's targets are a list. Empty means every location. A country target matches the whole country; adding a region
 * or a city narrows that one entry.
 *
 * 🔴 It fails closed: a visitor whose location is unknown sees only ads with no targeting, so an advertiser who chose Nigeria
 * never pays for a view that cannot be shown to be in Nigeria.
 *
 * The filter runs in the browser, on the cached payload (the serving engine's stage 2). The payload is one CDN file shared by
 * every visitor, which is what keeps serving free of per-visitor server work. A visitor who forges their own location only
 * changes what they themselves see.
 */
export interface TargetLocation {
  country: string;
  region?: string;
  city?: string;
}

export interface VisitorPlace {
  country: string | null;
  region: string | null;
  city: string | null;
}

export const MAX_TARGETS = 20;

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  // eslint-disable-next-line no-control-regex -- refuse control characters
  return t && t.length <= max && !/[\u0000-\u001f]/.test(t) ? t : undefined;
};

/** Clean a list from the browser: anything malformed is dropped, duplicates go, and it is capped. */
export function normalizeTargets(raw: unknown): TargetLocation[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TargetLocation[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const country = typeof r.country === "string" ? r.country.trim().toUpperCase() : "";
    if (!/^[A-Z]{2}$/.test(country)) continue;
    const region = text(r.region, 16);
    const city = text(r.city, 80);
    const key = `${country}|${region?.toLowerCase() ?? ""}|${city?.toLowerCase() ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ country, ...(region ? { region } : {}), ...(city ? { city } : {}) });
    if (out.length >= MAX_TARGETS) break;
  }
  return out;
}

const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;

function matchesOne(t: TargetLocation, v: VisitorPlace): boolean {
  if (!v.country || t.country !== v.country.toUpperCase()) return false;
  if (t.region && (!v.region || !same(t.region, v.region))) return false;
  if (t.city && (!v.city || !same(t.city, v.city))) return false;
  return true;
}

/** May this visitor be shown an ad with these targets? No targets: yes. Unknown visitor: only with no targets. */
export function locationAllowed(targets: readonly TargetLocation[] | null | undefined, visitor: VisitorPlace | null): boolean {
  if (!targets || targets.length === 0) return true;
  if (!visitor) return false;
  return targets.some((t) => matchesOne(t, visitor));
}

/** "Lagos, NG" or "NG": a short label for the wizard and the dashboard. */
export function targetLabel(t: TargetLocation): string {
  return t.city ? `${t.city}, ${t.country}` : t.region ? `${t.region}, ${t.country}` : t.country;
}
