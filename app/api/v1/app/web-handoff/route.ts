import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { handoffTarget, mintHandoff } from "@/lib/auth/web-handoff";
import { handoffLimiter } from "@/lib/rate-limit";
import { appClientOf } from "@/lib/sub/app-offer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/**
 * POST /api/v1/app/web-handoff { path } — a one-time link that opens this website page with the app's member already
 * signed in (lib/auth/web-handoff.ts). Only pages on the list; never a paying page for the iPhone app.
 */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in first.");
  const limit = await handoffLimiter.limit(`handoff:${user.id}`);
  if (!limit.success) return fail("rate_limited", "Give it a moment and try again.");
  let body: { path?: unknown } = {};
  try {
    body = (await request.json()) as { path?: unknown };
  } catch {
    /* refused below */
  }
  const target = handoffTarget(body.path, appClientOf(request));
  if (!target) return fail("bad_request", "That page can't be opened from the app.");
  const token = await mintHandoff(user.id, target.path).catch(() => null);
  if (!token) return fail("unavailable", "The website can't be opened right now. Try again shortly.");
  const origin = new URL(request.url).origin;
  return noStore(ok({ url: `${origin}/auth/handoff?t=${token}` }));
}
