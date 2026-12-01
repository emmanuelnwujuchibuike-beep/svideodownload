import { DEVICE_TZ_COOKIE } from "./device-zone-cookie";

/**
 * Hand the server this DEVICE's time zone in a first-party cookie, so regional limits follow where the person really
 * is, not a VPN's exit country (owner 2026-12-01; lib/geo/limit-region.ts). The zone is the same value the device
 * fingerprint already reads — nothing new about the person is collected. Written once per change; never throws
 * (`document.cookie` throws in a sandboxed embed).
 */
export function rememberDeviceZone(): void {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    const value = encodeURIComponent(zone);
    if (document.cookie.includes(`${DEVICE_TZ_COOKIE}=${value}`)) return;
    document.cookie = `${DEVICE_TZ_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
  } catch {
    // no cookie: the server falls back to the IP's country
  }
}
