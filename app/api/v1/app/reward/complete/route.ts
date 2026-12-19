import { z } from "zod";

import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { completeReward } from "@/lib/downloads/app-reward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

const schema = z.object({
  sessionId: z.string().uuid(),
  source: z.enum(["admob", "campaign", "none"]),
  campaignId: z.string().uuid().nullish(),
});

/**
 * POST /api/v1/app/reward/complete { sessionId, source, campaignId? } — what played before the save (0365). Granted by
 * the rules in lib/downloads/app-reward-rules.ts; 409 with `retryAfter` while the ad's minimum time or AdMob's
 * server-side verification is still pending. The granted session id then goes on each file's save URL as `r`. Bearer.
 */
export async function POST(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to save media.");
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("bad_request", "Send JSON.");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail("validation_failed", parsed.error.issues[0]?.message ?? "Invalid request.");
  const r = await completeReward(user.id, parsed.data.sessionId, parsed.data).catch(() => ({ granted: false as const, reason: "unavailable" }));
  if (r.granted) return noStore(ok(r));
  if (r.reason === "not_found") return fail("not_found", "That ad session wasn't found. Tap Save again.");
  if (r.reason === "expired") return fail("conflict", "That ad session expired. Tap Save again.", { reason: r.reason });
  if (r.reason === "unavailable") return fail("unavailable", "Saving isn't available right now. Try again.");
  return fail("conflict", "Watch the ad to the end to save.", { reason: r.reason, retryAfter: "retryAfter" in r ? r.retryAfter : undefined });
}
