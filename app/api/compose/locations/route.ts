import { getCached } from "@/lib/cache";
import { composeRoute } from "@/lib/compose/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Found = { provider_id: string; name: string; address: string | null; lat: number | null; lng: number | null };

/**
 * GET /api/compose/locations?q= — places to tag a post with, from Mapbox, server-side only (MAPBOX_TOKEN never reaches
 * the browser). Each search is cached for a day, and every place returned is kept in `locations` so a post points at our
 * own row. With no token configured it answers an empty list, and the Location tile says search isn't set up.
 */
export function GET(request: Request) {
  return composeRoute(
    request,
    async ({ db, url }) => {
      const token = process.env.MAPBOX_TOKEN?.trim();
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
      if (!token) return { configured: false, results: [] };
      if (q.length < 2) return { configured: true, results: [] };
      const found = await getCached<Found[]>(`compose:loc:${q.toLowerCase()}`, 86_400, async () => {
        const api = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&limit=8&types=address,street,neighborhood,locality,place,district,region,country&access_token=${encodeURIComponent(token)}`;
        const res = await fetch(api, { signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (!res?.ok) return [];
        const j = (await res.json().catch(() => null)) as { features?: { properties?: { mapbox_id?: string; name?: string; full_address?: string; coordinates?: { latitude?: number; longitude?: number } } }[] } | null;
        return (j?.features ?? [])
          .map((f) => f.properties ?? {})
          .filter((p) => p.mapbox_id && p.name)
          .map((p) => ({ provider_id: p.mapbox_id!, name: p.name!.slice(0, 120), address: p.full_address?.slice(0, 200) ?? null, lat: p.coordinates?.latitude ?? null, lng: p.coordinates?.longitude ?? null }));
      });
      if (!found.length) return { configured: true, results: [] };
      await db.from("locations").upsert(found.map((f) => ({ provider: "mapbox", ...f })), { onConflict: "provider,provider_id", ignoreDuplicates: true });
      const { data } = await db.from("locations").select("id, name, address, provider_id").eq("provider", "mapbox").in("provider_id", found.map((f) => f.provider_id));
      const byId = new Map(((data ?? []) as { id: string; name: string; address: string | null; provider_id: string }[]).map((r) => [r.provider_id, r]));
      return { configured: true, results: found.map((f) => byId.get(f.provider_id)).filter(Boolean).map((r) => ({ id: r!.id, name: r!.name, address: r!.address })) };
    },
    { bucket: "search" },
  );
}
