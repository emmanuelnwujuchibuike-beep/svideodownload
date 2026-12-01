import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { readAudienceLimits, type AudienceLimits } from "./audience-limits";

/*
  The read of settings.audience_limits on its own — imported by the batch code (./multi-link.ts) AND by the admin save
  (./audience-limits-server.ts, which itself imports the batch code), so neither imports the other in a loop.
*/

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
let cache: { at: number; value: AudienceLimits } | null = null;

/** settings.audience_limits (30 s cache). A failed or absent read = today's behaviour (the defaults). */
export async function getAudienceLimits(): Promise<AudienceLimits> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  if (!hasSupabase) return readAudienceLimits(null);
  try {
    const { data } = await createAdminClient().from("settings").select("value").eq("key", "audience_limits").maybeSingle();
    const value = readAudienceLimits(data?.value ?? null);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return readAudienceLimits(null);
  }
}

/** Forget the cached copy (after an admin save on this instance). */
export function clearAudienceLimitsCache(): void {
  cache = null;
}
