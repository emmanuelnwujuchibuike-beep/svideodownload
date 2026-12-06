import "server-only";

import { SITE_LABELS, siteOfPath, type SiteId } from "@/lib/analytics/site-of-path";
import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

/**
 * frenzsave.com against download.frenzsave.com (and ad.frenzsave.com's visits), over the last 1, 6, 12 and 24 hours
 * (owner, 2026-12-05: "comparison of both pages should be calculated last 1hr, 6hrs, 12hrs and 24hrs").
 *
 * From what the browser records: every analytics event carries the page path, and a subdomain's path sits under its
 * folder (lib/ads-site/host.ts analyticsPath). Downloads = completed downloads (`download_completed`); visitors =
 * distinct devices with a page view; page views = page views. Bots excluded. Real counts — a site with nothing reads 0.
 * Read when the admin opens the tab or presses Refresh; nothing runs on a timer.
 */
export const COMPARISON_WINDOWS = [1, 6, 12, 24] as const;
export type WindowHours = (typeof COMPARISON_WINDOWS)[number];
export const COMPARED_SITES = ["main", "download", "ad"] as const satisfies readonly SiteId[];
export type ComparedSite = (typeof COMPARED_SITES)[number];

export interface SiteFigures {
  downloads: number;
  visitors: number;
  pageViews: number;
}
export interface SiteComparison {
  at: string;
  sites: { id: ComparedSite; label: string; windows: Record<WindowHours, SiteFigures> }[];
  /** true when a read stopped at its cap — the figures are then a floor, and the panel says so */
  capped: boolean;
}

interface Row {
  event_type: string;
  path: string | null;
  visitor_id: string | null;
  occurred_at: string;
}

const CAP = 200_000;

/** Pure: the figures from the rows (exported for the test). */
export function compareSites(rows: readonly Row[], now: number): Omit<SiteComparison, "at" | "capped"> {
  const empty = (): SiteFigures => ({ downloads: 0, visitors: 0, pageViews: 0 });
  const figures = new Map<ComparedSite, Record<WindowHours, SiteFigures>>();
  const devices = new Map<string, Set<string>>();
  for (const s of COMPARED_SITES) figures.set(s, { 1: empty(), 6: empty(), 12: empty(), 24: empty() });
  for (const r of rows) {
    const site = siteOfPath(r.path);
    if (!site || !(COMPARED_SITES as readonly string[]).includes(site)) continue;
    const age = now - Date.parse(r.occurred_at);
    if (!(age >= 0 && age <= 24 * 3_600_000)) continue;
    for (const h of COMPARISON_WINDOWS) {
      if (age > h * 3_600_000) continue;
      const f = figures.get(site as ComparedSite)![h];
      if (r.event_type === "download_completed") f.downloads++;
      else if (r.event_type === "page_view") {
        f.pageViews++;
        if (r.visitor_id) {
          const key = `${site}|${h}`;
          const seen = devices.get(key) ?? new Set<string>();
          seen.add(r.visitor_id);
          devices.set(key, seen);
        }
      }
    }
  }
  for (const s of COMPARED_SITES) for (const h of COMPARISON_WINDOWS) figures.get(s)![h].visitors = devices.get(`${s}|${h}`)?.size ?? 0;
  return { sites: COMPARED_SITES.map((id) => ({ id, label: SITE_LABELS[id], windows: figures.get(id)! })) };
}

export async function fetchSiteComparison(now = Date.now()): Promise<SiteComparison> {
  const since = new Date(now - 24 * 3_600_000).toISOString();
  const db = createAdminClient();
  const { rows, capped, error } = await paginatedSelect<Row>(
    (lo, hi) =>
      db
        .from("analytics_events")
        .select("event_type, path, visitor_id, occurred_at")
        .in("event_type", ["page_view", "download_completed"])
        .eq("is_bot", false)
        /*
          🔴 received_at, NOT occurred_at (2026-12-06: "Couldn't read the figures"): occurred_at has no index, so this
          filter scanned every page view ever recorded and hit the 8 s statement timeout. received_at is what the
          (event_type, received_at) where not is_bot index covers — 4.8 s → 0.4 s. compareSites still buckets by occurred_at.
        */
        .gte("received_at", since)
        .order("received_at", { ascending: false })
        .range(lo, hi) as unknown as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
    CAP,
  );
  // a failed read is an error the panel shows — never a table of zeros that reads as "nobody came"
  if (error) throw new Error(error.message);
  return { at: new Date(now).toISOString(), capped, ...compareSites(rows, now) };
}
