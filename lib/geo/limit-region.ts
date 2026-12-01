import { DEVICE_TZ_COOKIE } from "./device-zone-cookie";
import { countryForTimeZone } from "./timezone-country";

export { DEVICE_TZ_COOKIE };

/**
 * The country used for REGIONAL download and batch limits (owner 2026-12-01: "the region shouldn't mislead country for
 * users with VPN, make sure it identifies the IP location and fingerprint location and not VPN location").
 *
 *   1. The DEVICE's own time zone (sent by the browser in the first-party `frenz_tz` cookie — the same value the device
 *      fingerprint reads). A VPN changes the IP's country, never the phone's clock zone, so this is the person's real
 *      location whether or not a VPN is on.
 *   2. Only when the device sent no known zone: the IP's country from the edge (cf-ipcountry / x-vercel-ip-country).
 *
 * `vpnSuspected` = both are known and disagree (the IP says one country, the device another) — recorded, never used
 * to refuse anyone. Unknown → "" (no regional override applies; the base limits do).
 */

export interface LimitRegion {
  country: string;
  source: "device" | "ip" | "none";
  ipCountry: string;
  deviceCountry: string;
  vpnSuspected: boolean;
}

function cookieValue(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(i + 1).trim()).slice(0, 64);
    } catch {
      return null;
    }
  }
  return null;
}

export function limitRegion(headers: Headers): LimitRegion {
  const raw = (headers.get("cf-ipcountry") || headers.get("x-vercel-ip-country") || "").trim().toUpperCase();
  const ipCountry = /^[A-Z]{2}$/.test(raw) && raw !== "XX" && raw !== "T1" ? raw : "";
  const deviceCountry = countryForTimeZone(cookieValue(headers.get("cookie"), DEVICE_TZ_COOKIE));
  const country = deviceCountry || ipCountry;
  return {
    country,
    source: deviceCountry ? "device" : ipCountry ? "ip" : "none",
    ipCountry,
    deviceCountry,
    vpnSuspected: !!deviceCountry && !!ipCountry && deviceCountry !== ipCountry,
  };
}

/** The device's own time zone (the `frenz_tz` cookie), for showing an admin the person's local time. */
export function deviceTimeZone(headers: Headers): string | null {
  const z = cookieValue(headers.get("cookie"), DEVICE_TZ_COOKIE);
  return z && /^[A-Za-z_+\-/0-9]{1,64}$/.test(z) ? z : null;
}
