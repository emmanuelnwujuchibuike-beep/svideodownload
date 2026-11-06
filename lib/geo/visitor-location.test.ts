import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { countryFromHeaders } from "@/lib/monetization/context";
import { geoFromHeaders } from "@/lib/analytics/enrich";
import { viewGeo } from "@/lib/social/view-geo";

import { visitorLocation } from "./visitor-location";

const h = (o: Record<string, string>) => new Headers(o);

/** A visitor in Nigeria as Vercel really received them on 2026-11-06: Cloudflare's server in the x-vercel headers. */
const LAGOS_VIA_AMSTERDAM = { "cf-ray": "a563412e9c7d9466-AMS", "cf-connecting-ip": "203.0.113.9", "cf-ipcountry": "NG", "cf-ipcity": "Lagos", "cf-region-code": "LA", "x-vercel-ip-country": "NL", "x-vercel-ip-city": "Amsterdam", "x-vercel-ip-country-region": "NH" };

describe("a visitor's location is theirs, never the network's", () => {
  it("behind Cloudflare the real place wins and the x-vercel place is ignored", () => {
    expect(visitorLocation(h(LAGOS_VIA_AMSTERDAM))).toEqual({ country: "NG", region: "LA", city: "Lagos" });
  });

  it("without Cloudflare's city headers the city stays unknown: it never falls back to Amsterdam", () => {
    const { "cf-ipcity": _c, "cf-region-code": _r, ...noCity } = LAGOS_VIA_AMSTERDAM;
    expect(visitorLocation(h(noCity))).toEqual({ country: "NG", region: null, city: null });
  });

  it("every reader in the app gives the same answer (teeth: these used to answer NL / Amsterdam)", () => {
    const headers = h(LAGOS_VIA_AMSTERDAM);
    expect(geoFromHeaders(headers)).toEqual({ country: "NG", region: "LA", city: "Lagos" });
    expect(viewGeo(headers)).toEqual({ country: "NG", city: "Lagos" });
    expect(countryFromHeaders(headers)).toBe("NG");
  });

  it("a request that reached Vercel directly still has a location", () => {
    expect(visitorLocation(h({ "x-vercel-ip-country": "ke", "x-vercel-ip-city": "Nairobi", "x-vercel-ip-country-region": "30" }))).toEqual({ country: "KE", region: "30", city: "Nairobi" });
  });

  it("unknown, Tor and malformed values are not places", () => {
    for (const c of ["XX", "T1", "", "NGA", "1"]) expect(visitorLocation(h({ "cf-ray": "x", "cf-ipcountry": c })).country, c).toBeNull();
  });

  it("decodes a URL-encoded city and refuses control characters or an overlong one", () => {
    expect(visitorLocation(h({ "cf-ray": "x", "cf-ipcity": "S%C3%A3o%20Paulo" })).city).toBe("São Paulo");
    expect(visitorLocation(h({ "cf-ray": "x", "cf-ipcity": "a%0Ab" })).city).toBeNull();
    expect(visitorLocation(h({ "cf-ray": "x", "cf-ipcity": "a".repeat(81) })).city).toBeNull();
  });

  it("no location reader outside this file touches the x-vercel-ip city or region headers", () => {
    for (const f of ["lib/analytics/enrich.ts", "lib/social/view-geo.ts", "lib/monetization/context.ts"]) expect(readFileSync(f, "utf8"), f).not.toMatch(/x-vercel-ip/);
  });
});
