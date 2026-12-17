import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { ok } from "@/lib/api/respond";
import { appMediaSavingOn } from "@/lib/downloads/app-media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/app/config — the native app's admin-controlled switches. Today one:
 * `mediaSaving` (flag `app-media-saving`, OFF by default) — whether Scan & Rewatch saves
 * media from pasted links. The media routes enforce it too; this only shapes the UI.
 */
export async function GET(request: Request) {
  const user = await getSessionUser(request).catch(() => null);
  return noStore(ok({ mediaSaving: await appMediaSavingOn(user?.id ?? null) }));
}
