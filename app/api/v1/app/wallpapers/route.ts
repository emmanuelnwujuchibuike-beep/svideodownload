import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { getUserPlan } from "@/lib/monetization/plan";
import { appClientOf } from "@/lib/sub/app-offer";
import { wallpaperCredit, type Wallpaper } from "@/lib/wallpapers";
import { wallpaperDailyLimit } from "@/lib/wallpapers-limits";
import { listWallpapers } from "@/lib/wallpapers-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/** One grid tile and its viewer: only what the app draws. Downloads is a real count (never boosted). */
function appWallpaper(w: Wallpaper, origin: string) {
  const abs = (u: string) => (u.startsWith("/") ? `${origin}${u}` : u);
  return {
    id: w.id,
    name: w.name,
    category: w.category,
    thumbUrl: abs(w.thumbUrl || w.url),
    imageUrl: abs(w.url),
    width: w.width,
    height: w.height,
    credit: wallpaperCredit(w),
    downloads: w.downloads,
    proOnly: !!w.proOnly,
  };
}

/**
 * GET /api/v1/app/wallpapers — the website's wallpaper library for the native app (lib/wallpapers-server.ts, the same
 * list wallpapers.frenzsave.com shows), plus the viewer's free daily download allowance (0 = no cap). Saving goes through
 * the website's one download door, /api/wallpaper?dl=1, which enforces that allowance.
 * The iPhone app never gets the Pro-only wallpapers: it sells nothing, so it shows nothing it can't let you save
 * (App Store 3.1.1). Signed out may browse, as on the website. Web cookie or native Bearer.
 * 0365: in the app a wallpaper save is one of the app's monthly saves (with its reward ad, sign-in required), not the
 * website's daily wallpaper allowance — so the app gets no daily number (0).
 */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  try {
    // No viewer id for the list: the app draws no like/save marks, and a viewer list adds two lookups over every id.
    const [all, plan] = await Promise.all([listWallpapers(null), getUserPlan(user?.id ?? null)]);
    const ios = appClientOf(request) === "ios";
    const origin = new URL(request.url).origin;
    const shown = all.filter((w) => !(ios && w.proOnly));
    const categories = [...new Set(shown.map((w) => w.category).filter(Boolean))];
    return noStore(ok({ wallpapers: shown.map((w) => appWallpaper(w, origin)), categories, dailyLimit: appClientOf(request) ? 0 : wallpaperDailyLimit(plan) }));
  } catch {
    return fail("upstream_error", "Wallpapers couldn't load right now.");
  }
}
