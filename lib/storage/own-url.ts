/**
 * Whether a URL points at OUR OWN storage (R2's public base, or Supabase Storage's public-object path) — the same
 * place `uploadPostMedia` / `uploadWithPlan` always upload to. `.url()` alone only checks shape and accepts any
 * outside address, which would let a message or a chat wallpaper make other members' phones load something we never
 * stored. Client-safe (env only).
 */
export function isOwnStorageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const r2Base = process.env.R2_PUBLIC_BASE_URL?.replace(/\/$/, "");
    if (r2Base && url.startsWith(r2Base)) return true;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabaseUrl) {
      const supabaseHost = new URL(supabaseUrl).host;
      if (u.host === supabaseHost && u.pathname.startsWith("/storage/v1/object/public/")) return true;
    }
    return false;
  } catch {
    return false;
  }
}
