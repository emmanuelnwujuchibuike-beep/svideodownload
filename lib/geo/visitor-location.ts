/**
 * Where a visitor really is (owner, 2026-11-06: "I don't want cities location to use network location like Amsterdam").
 *
 * 🔴 Cloudflare sits in front of the site, so Vercel sees Cloudflare's server as the visitor: behind Cloudflare,
 * `x-vercel-ip-*` names Cloudflare's own location. That is how a visitor in Nigeria was stored as Amsterdam (71% of
 * signed-in page views read NL on 2026-11-06). Those headers are read ONLY when the request did not come through Cloudflare.
 *
 * Cloudflare's own `cf-*` headers describe the visitor's real connection, the same one the rating details show as the
 * network address (`cf-connecting-ip`). `cf-ipcountry` is always sent. `cf-ipcity` and `cf-region-code` are sent only when
 * Cloudflare's "Add visitor location headers" managed transform is on. Without it the city is null: an unknown city is
 * never filled in from anywhere else.
 *
 * Header arithmetic only (no I/O), so it runs on the edge. Never stores or returns the IP.
 */
export interface VisitorLocation {
  country: string | null;
  region: string | null;
  city: string | null;
}

function clean(raw: string | null, max: number): string | null {
  if (!raw) return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    /* not URL-encoded: use it as it came */
  }
  value = value.trim();
  // eslint-disable-next-line no-control-regex -- refuse control characters in a header value
  return value && value.length <= max && !/[\u0000-\u001f]/.test(value) ? value : null;
}

function cleanCountry(raw: string | null): string | null {
  const c = (raw ?? "").trim().toUpperCase();
  // XX = unknown and T1 = Tor, in Cloudflare's own words: neither is a place
  return /^[A-Z]{2}$/.test(c) && c !== "XX" && c !== "T1" ? c : null;
}

export function visitorLocation(h: Headers): VisitorLocation {
  const viaCloudflare = !!(h.get("cf-ray") || h.get("cf-connecting-ip"));
  if (viaCloudflare) {
    return { country: cleanCountry(h.get("cf-ipcountry")), region: clean(h.get("cf-region-code"), 16), city: clean(h.get("cf-ipcity"), 80) };
  }
  // a request that reached Vercel directly: here Vercel's headers do describe the visitor
  return { country: cleanCountry(h.get("x-vercel-ip-country")), region: clean(h.get("x-vercel-ip-country-region"), 16), city: clean(h.get("x-vercel-ip-city"), 80) };
}
