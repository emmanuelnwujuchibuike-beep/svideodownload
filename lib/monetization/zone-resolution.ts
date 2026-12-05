import { AD_FORMATS } from "@/lib/monetization/ad-schema";
import { getAdsForZone } from "@/lib/monetization/ads";
import { getMonetizationSettings, type MonetizationSettings } from "@/lib/monetization/settings";
import type { AdSlotData } from "@/lib/monetization/types";

/**
 * How a placement ZONE becomes a servable ad — the rules /api/ads,
 * /api/ads/vast and /api/ads/inventory all share.
 *
 * Moved out of app/api/ads/route.ts unchanged (2026-10-05) so the inventory
 * endpoint can ask "would this zone serve anything?" by running the SAME code
 * the real request runs, instead of a second copy of these rules that would
 * drift — a route file cannot export helpers, so they had to live here.
 */

/**
 * The global network/format toggles, so an admin can disable a whole network or
 * unit type without editing every row.
 *
 * The `popunder` switch is the gate for click-hijacking units. Unlike the
 * original it defaults OFF, so a pop row serves nothing until an operator
 * deliberately enables it.
 */
export async function allowedFilter(): Promise<(a: AdSlotData, zone: string) => boolean> {
  const settings = await getMonetizationSettings();
  return (a: AdSlotData, zone: string) => {
    const net = a.network.toLowerCase();
    if (!settings.adsense && net.includes("adsense")) return false;
    if (!settings.adsterra && net.includes("adsterra")) return false;
    if (!settings.propellerads && net.includes("propeller")) return false;
    /*
      The interstitial switch gates the full-screen PLACEMENTS, not just the
      `video` format.

      It previously only blocked `video`, so a display unit on the idle or
      after-download placement served even with the switch off — while the
      component's own documentation claimed the gate was server-side. The
      inverse also bit: with the switch off (its default) a correctly configured
      interstitial looked broken for a reason nothing surfaced.
    */
    if (!settings.interstitial && INTERSTITIAL_ZONES.has(zone)) return false;
    if (!settings.interstitial && a.format === "video") return false;
    // Off by default — a pop row serves nothing until deliberately enabled.
    if (!settings.popunder && a.format === "pop") return false;
    // a row in a format this code no longer renders (a removed network's rows left in the table) never serves
    if (!(AD_FORMATS as readonly string[]).includes(a.format)) return false;
    return true;
  };
}

/** Placements that take over the screen — gated by the `interstitial` switch. */
const INTERSTITIAL_ZONES: ReadonlySet<string> = new Set([
  "idle_interstitial",
  "download_complete",
  "exit_intent_popup",
]);


/**
 * What /api/ads answers for ONE zone to a free (non-premium) visitor — exactly
 * the expression the route's single-zone and batch forms evaluate.
 */
export async function resolveSlotForFreeVisitor(zone: string): Promise<AdSlotData | null> {
  const allowed = await allowedFilter();
  const first = (await getAdsForZone(zone)).filter((a) => allowed(a, zone))[0] ?? null;
  return first;
}

/** The `?zone=global&all=1` form: every allowed page-level script row. */
export async function resolveGlobalScriptsForFreeVisitor(): Promise<AdSlotData[]> {
  const allowed = await allowedFilter();
  return (await getAdsForZone("global")).filter((a) => allowed(a, "global"));
}

/**
 * Where /api/ads/vast would START its VAST chain for a zone, or null when it would answer `{ ad: null }` without fetching
 * anything (shared with /api/ads/inventory, so the two cannot disagree).
 *
 * HilltopAds was the only VAST source (ExoClick went first), and it was removed on 2026-12-05 (owner: "i no longer use
 * hilltop ad … remove"). No network is configured, so every zone answers "no video" and each gate goes on without one.
 * A future VAST network starts here.
 */
export async function resolveVastSource(
  _settings: MonetizationSettings,
  _zone: string,
): Promise<{ adId: string; url: string } | null> {
  return null;
}
