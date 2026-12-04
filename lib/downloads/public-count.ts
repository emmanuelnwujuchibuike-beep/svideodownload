import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { parseDownloadStats, SAMPLE_MULTIPLIER, withSample, type DownloadStats } from "./download-stats-model";

export { SAMPLE_MULTIPLIER };

/**
 * The total downloads shown beside the platforms line under the paste box (owner, 2026-12-03: "put Download beside this
 * paste box — just the number and the title … the title shouldn't make users confused whether it is a platform's
 * downloads or the general total, and it shouldn't occupy much space").
 *
 *   · REAL: the `downloads` rows — one per FILE, not per link (a post that holds 6 media saved is 6: a guest's is
 *     written per file by /api/download, a member's per file by features/history/sync.ts). The same count as the admin
 *     dashboard's "Total downloads".
 *   · SAMPLE (owner, same day: "the 10x sample multiplier is a test … I just want to test with some figures and switch
 *     it back off, just like the users' ad 10x multiplier … make it show global with a sample text when the switch is
 *     on"): an admin switch, off by default. While on, the figure is ×10 AND is labelled "Sample total" on the page, so no
 *     visitor reads it as the real total. Off, the real number again.
 *
 * Read when the page is (re)generated, never per visitor — like the other landing settings. Saving the switch rebuilds
 * the pages (/api/admin/downloads-counter → revalidatePath). Fails open: no figure at all, never a guessed one.
 */

export const DOWNLOADS_COUNTER_KEY = "downloads_counter";

export interface DownloadsCounterSettings {
  /** the test figures: ×10 with a visible "Sample total" label */
  sample: boolean;
}

export interface PublicDownloadCount {
  value: number;
  sample: boolean;
}

export function normalizeCounterSettings(v: unknown): DownloadsCounterSettings {
  return { sample: !!v && typeof v === "object" && (v as { sample?: unknown }).sample === true };
}

/** What the page shows: the real total, or ×10 marked as a sample. */
export function displayedCount(total: number, s: DownloadsCounterSettings): PublicDownloadCount {
  return s.sample ? { value: total * SAMPLE_MULTIPLIER, sample: true } : { value: total, sample: false };
}

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
let cache: { at: number; value: PublicDownloadCount | null } | null = null;

export async function getCounterSettings(): Promise<DownloadsCounterSettings> {
  if (!hasSupabase) return { sample: false };
  const { data } = await createAdminClient().from("settings").select("value").eq("key", DOWNLOADS_COUNTER_KEY).maybeSingle();
  return normalizeCounterSettings(data?.value);
}

export async function setCounterSettings(next: DownloadsCounterSettings): Promise<DownloadsCounterSettings> {
  const value = normalizeCounterSettings(next);
  const { error } = await createAdminClient().from("settings").upsert({ key: DOWNLOADS_COUNTER_KEY, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = null;
  return value;
}

export async function getPublicDownloadCount(): Promise<PublicDownloadCount | null> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  if (!hasSupabase) return null;
  try {
    const [settings, { count, error }] = await Promise.all([
      getCounterSettings().catch(() => ({ sample: false })),
      // owner 2026-12-04: the paste box shows the last 24 hours (all time is in the sheet)
      createAdminClient().from("downloads").select("id", { count: "exact", head: true }).gte("created_at", new Date(Date.now() - 86_400_000).toISOString()),
    ]);
    if (error || typeof count !== "number") return null;
    const value = count >= 0 ? displayedCount(count, settings) : null;
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return null; // no figure rather than a wrong one — and a failure is not cached
  }
}

/**
 * Everything the badge and its sheet show (owner, 2026-12-04: live on every refresh, the last 24 hours, top platforms and
 * time). One database call (`public_download_stats`, 0339). Before 0339 runs: the total, the last 24 hours and the
 * all-time platforms from plain reads, the rest absent. Read by /api/downloads/stats, which the CDN holds for 30 s.
 */
export async function getDownloadStats(): Promise<DownloadStats | null> {
  if (!hasSupabase) return null;
  const db = createAdminClient();
  const settings = await getCounterSettings().catch(() => ({ sample: false }));
  const { data, error } = await db.rpc("public_download_stats");
  if (!error && data) {
    const r = data as Record<string, unknown>;
    const parsed = parseDownloadStats({ total: Number(r.total), last24h: Number(r.last_24h), last7d: r.last_7d, last30d: r.last_30d, platforms: (r.platforms as Record<string, unknown>[] | undefined)?.map((p) => ({ platform: p.platform, total: p.total, last24h: p.last_24h })), hours: r.hours });
    return parsed ? withSample(parsed, settings.sample) : null;
  }
  // before 0339: what plain reads can answer
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  // owner 2026-12-04: the sheet reads the last 7 and 30 days too (downloads_created_at_idx makes these range counts cheap)
  const [total, day, week, month, plats] = await Promise.all([
    db.from("downloads").select("id", { count: "exact", head: true }),
    db.from("downloads").select("id", { count: "exact", head: true }).gte("created_at", ago(1)),
    db.from("downloads").select("id", { count: "exact", head: true }).gte("created_at", ago(7)),
    db.from("downloads").select("id", { count: "exact", head: true }).gte("created_at", ago(30)),
    db.from("platform_stats").select("platform, total_downloads").order("total_downloads", { ascending: false }).limit(12),
  ]);
  if (total.error || typeof total.count !== "number") return null;
  const parsed = parseDownloadStats({
    total: total.count,
    last24h: day.count ?? 0,
    last7d: week.error ? null : (week.count ?? null),
    last30d: month.error ? null : (month.count ?? null),
    platforms: ((plats.data ?? []) as { platform: string; total_downloads: number }[]).map((p) => ({ platform: p.platform, total: p.total_downloads, last24h: null })),
    hours: [],
  });
  return parsed ? withSample(parsed, settings.sample) : null;
}
