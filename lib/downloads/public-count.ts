import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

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
export const SAMPLE_MULTIPLIER = 10;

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
      createAdminClient().from("downloads").select("id", { count: "exact", head: true }),
    ]);
    if (error || typeof count !== "number") return null;
    const value = count > 0 ? displayedCount(count, settings) : null;
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return null; // no figure rather than a wrong one — and a failure is not cached
  }
}
