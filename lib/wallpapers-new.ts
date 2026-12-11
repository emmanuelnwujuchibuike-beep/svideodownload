import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The Wallpapers cube's "+N new" (owner, 2026-12-10: "make this Wallpaper button show a small new at the top edge that shows
 * +5 new; when the user clicks the Wallpaper button and enters, the new should go away").
 *
 * When the landing / /downloads page is generated (never per visitor) it carries the publish times of the newest wallpapers
 * of the last 30 days — a real list, so the number is always counted from real wallpapers (features/downloads/
 * wallpaper-new-badge.tsx counts the ones newer than this device's last visit to /wallpapers). Empty on any failure: no badge.
 */
export const NEW_WALLPAPER_WINDOW_DAYS = 30;

export async function getRecentWallpaperTimes(): Promise<number[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  try {
    const since = new Date(Date.now() - NEW_WALLPAPER_WINDOW_DAYS * 86_400_000).toISOString();
    const { data, error } = await createAdminClient()
      .from("wallpapers")
      .select("created_at")
      .eq("status", "published")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error || !data) return [];
    return (data as { created_at: string | null }[]).map((r) => Date.parse(r.created_at ?? "")).filter((t) => Number.isFinite(t));
  } catch {
    return [];
  }
}
