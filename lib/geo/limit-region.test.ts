import { describe, expect, it } from "vitest";

import { limitRegion } from "./limit-region";
import { countryForTimeZone } from "./timezone-country";

/* Owner 2026-12-01: the region must be the person's real location, not a VPN's exit country. */

const h = (o: Record<string, string>) => new Headers(o);

describe("the region for limits — the device's location, never a VPN's", () => {
  it("a VPN: the IP says US, the phone's own zone says Lagos → Nigeria, flagged", () => {
    expect(limitRegion(h({ "cf-ipcountry": "US", cookie: "a=1; frenz_tz=Africa%2FLagos; b=2" }))).toEqual({ country: "NG", source: "device", ipCountry: "US", deviceCountry: "NG", vpnSuspected: true });
  });
  it("no VPN: both agree → that country, not flagged", () => {
    expect(limitRegion(h({ "x-vercel-ip-country": "GB", cookie: "frenz_tz=Europe%2FLondon" }))).toMatchObject({ country: "GB", source: "device", vpnSuspected: false });
  });
  it("no device zone yet → the IP's country", () => {
    expect(limitRegion(h({ "cf-ipcountry": "gh" }))).toMatchObject({ country: "GH", source: "ip" });
  });
  it("an unknown / non-country zone (UTC) → the IP's country; Tor / unknown IP codes are ignored", () => {
    expect(limitRegion(h({ "cf-ipcountry": "KE", cookie: "frenz_tz=UTC" }))).toMatchObject({ country: "KE", source: "ip" });
    expect(limitRegion(h({ "cf-ipcountry": "T1" }))).toMatchObject({ country: "", source: "none" });
    expect(limitRegion(h({ "cf-ipcountry": "XX" }))).toMatchObject({ country: "", source: "none" });
  });
  it("a malformed cookie never throws", () => {
    expect(limitRegion(h({ cookie: "frenz_tz=%E0%A4%A" })).country).toBe("");
  });
});

describe("time zone → country", () => {
  it("knows the common zones, old aliases included", () => {
    for (const [z, c] of [["Africa/Lagos", "NG"], ["Africa/Accra", "GH"], ["Africa/Nairobi", "KE"], ["America/New_York", "US"], ["Asia/Kolkata", "IN"], ["Asia/Calcutta", "IN"], ["Europe/London", "GB"], ["Europe/Kiev", "UA"], ["Australia/Sydney", "AU"]] as const) {
      expect(countryForTimeZone(z), z).toBe(c);
    }
  });
  it("UTC, Etc/* and junk → unknown", () => {
    for (const z of ["UTC", "Etc/GMT+1", "", "Mars/Olympus", null]) expect(countryForTimeZone(z as string)).toBe("");
  });
});
