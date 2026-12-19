import { z } from "zod";

import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { appDeviceHash } from "@/lib/downloads/app-free-saves";
import { REWARD_MAX_ITEMS, startReward } from "@/lib/downloads/app-reward";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

const schema = z.object({ items: z.number().int().min(1).max(REWARD_MAX_ITEMS) });

/**
 * POST /api/v1/app/reward/start { items } — before a free member's Save in the app (0365): opens one reward session for
 * the tap's files and says what to play — the platform's AdMob rewarded unit, a Frenz ad-platform video campaign, or
 * nothing available. `required: false` for Pro / Business or while the admin's reward ad is off. Bearer.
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
  try {
    return noStore(ok(await startReward(user.id, appDeviceHash(request), parsed.data.items, request.headers.get("x-client"))));
  } catch {
    return fail("unavailable", "Saving isn't available right now. Try again.");
  }
}
