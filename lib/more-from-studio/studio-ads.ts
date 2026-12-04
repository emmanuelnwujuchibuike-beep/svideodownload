/**
 * Apps Studio ads in the Studio sheet (0337) — the names shared by the server-rendered sheet
 * (features/more-from-studio/studio-more.tsx) and the runtime that fills it (public/studio-ads.js).
 *
 * The runtime is a STATIC file, not a module of any route: it is requested only when a visitor reaches for the Studio
 * button, so the landing and Download pages carry none of it (owner 2026-11-05: the Studio must not touch the page
 * budget). Bump `?v=` whenever public/studio-ads.js changes, or browsers keep the old copy.
 *
 * What it does, all inside the sheet and only after the visitor's intent:
 *   · reads the shared self-ad payload (`/api/ads/self?b=<5-minute bucket>`, CDN-cached and the same for everyone — the
 *     request the rest of the ad layer already makes; the tab's sessionStorage copy is used when it is current) and takes
 *     `placements.studio_page` — already capped at the slot count and cleared of social links by the engine
 *     (lib/ads-platform/eligibility.ts);
 *   · applies the per-visitor rules the engine leaves to the browser: the campaign window to the second and location
 *     targeting (lib/ads-platform/targeting.ts, from the place the ad layer stored for this tab);
 *   · warms each picture and video cover at once, and buffers the videos near the view while the sheet is open, so a tap
 *     plays at once — every video stops when the sheet closes (no work while nobody is looking);
 *   · counts views (half on screen for one second), taps and video plays through `rpc/track_ad_events`, the same
 *     transport as features/ads-platform/ad-events-client.ts.
 */

export const STUDIO_ADS_SCRIPT = "/studio-ads.js?v=2";
export const STUDIO_ADS_SECTION_ID = "frenz-studio-ads";
export const STUDIO_ADS_LIST_ID = "frenz-studio-ad-list";
/** The page name Apps Studio events carry (ad_events.page). */
export const STUDIO_ADS_PAGE = "studio";
