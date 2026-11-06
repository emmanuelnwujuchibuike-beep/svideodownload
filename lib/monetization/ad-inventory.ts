import { anyCampaignLive } from "@/lib/ads-platform/server";
import { parseCatalog } from "@/lib/ads-platform/offer";
import { priceSheet } from "@/lib/ads-platform/public-offer";
import { AD_ZONES } from "@/lib/monetization/ad-schema";
import type { AdInventory } from "@/lib/monetization/ad-inventory-shape";
import { resolveMonetagPlacements, resolveMonetagTags } from "@/lib/monetization/monetag";
import { getMonetizationSettings } from "@/lib/monetization/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  resolveGlobalScriptsForFreeVisitor,
  resolveSlotForFreeVisitor,
  resolveVastSource,
} from "@/lib/monetization/zone-resolution";

/**
 * Compute the inventory by running the SAME resolvers the real ad requests run
 * (lib/monetization/zone-resolution.ts), for a free visitor — the widest
 * audience, so a zone that could serve anyone is listed. A premium visitor
 * still gets `null` from the real endpoint; the inventory is a superset and
 * only ever decides whether ASKING is worthwhile.
 *
 * No second copy of the serving rules exists: if /api/ads would serve a zone,
 * this lists it, by construction.
 */
export async function computeAdInventory(): Promise<AdInventory> {
  const settings = await getMonetizationSettings();
  const zones = AD_ZONES.filter((z) => z !== "global");
  const [slotHits, vastHits, globals, self, houseFromCents] = await Promise.all([
    Promise.all(zones.map(async (z) => ((await resolveSlotForFreeVisitor(z)) ? z : null))),
    Promise.all(zones.map(async (z) => ((await resolveVastSource(settings, z)) ? z : null))),
    resolveGlobalScriptsForFreeVisitor(),
    // lazily, so a missing service key is a false here and never a failed inventory
    Promise.resolve().then(() => anyCampaignLive(createAdminClient())).catch(() => false),
    // the house ad's price: never a failed inventory, it just names no price
    Promise.resolve().then(async () => { const { data } = await createAdminClient().rpc("ad_catalog"); return priceSheet(parseCatalog(data)).fromPerDayCents; }).catch(() => null),
  ]);
  return {
    v: 1,
    slots: slotHits.filter((z): z is (typeof zones)[number] => z !== null),
    vast: vastHits.filter((z): z is (typeof zones)[number] => z !== null),
    global: globals.some((a) => !!a.scriptCode),
    monetag: resolveMonetagTags(settings).length + resolveMonetagPlacements(settings).length > 0,
    self,
    ...(houseFromCents ? { houseFromCents } : {}),
  };
}
