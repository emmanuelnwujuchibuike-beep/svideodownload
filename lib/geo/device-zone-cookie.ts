/**
 * The first-party cookie that carries the DEVICE's time zone (lib/geo/limit-region.ts). Its own file on purpose: the
 * browser side (remember-device-zone.ts) needs only this name, never the time-zone → country table, which would add
 * ~2 kB to every page that downloads (the /home budget caught it, 2026-12-01).
 */
export const DEVICE_TZ_COOKIE = "frenz_tz";
