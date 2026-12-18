import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { ok } from "@/lib/api/respond";
import { appMediaSavingOn } from "@/lib/downloads/app-media";
import { appDeviceHash, appSaveAllowance } from "@/lib/downloads/app-free-saves";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/app/config — the native app's admin-controlled switches. Today one:
 * `mediaSaving` (flag `app-media-saving`, OFF by default) — whether Scan & Rewatch saves
 * media from pasted links. The media routes enforce it too; this only shapes the UI.
 * `saves` (0359) — Pro, or how many of the free saves this account and phone have used; null signed out.
 */
export async function GET(request: Request) {
  const user = await getSessionUser(request).catch(() => null);
  const [mediaSaving, saves] = await Promise.all([appMediaSavingOn(user?.id ?? null), user ? appSaveAllowance(user.id, appDeviceHash(request)).catch(() => null) : Promise.resolve(null)]);
  return noStore(ok({ mediaSaving, saves }));
}
