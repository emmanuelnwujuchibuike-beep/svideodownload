import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { readHubSection, readOwnAchievements } from "@/lib/profile/hub-data";
import { getProfileHealth } from "@/lib/social/profile-health";
import { REPUTATION_RANKS, REPUTATION_WAYS } from "@/lib/social/reputation";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The sections the app shows on your own profile (the website's Insights and Only-you lists). */
const APP_HUB_KEYS = ["reputation", "achievements", "health", "analytics", "journey", "capsules", "journal", "friends", "activity"] as const;
type AppHubKey = (typeof APP_HUB_KEYS)[number];
const isAppHubKey = (k: string): k is AppHubKey => (APP_HUB_KEYS as readonly string[]).includes(k);

export function OPTIONS() {
  return corsPreflight();
}

/**
 * GET /api/v1/app/profile/hub/[key] — one section of YOUR profile hub, for the app (Bearer).
 *
 * The website's /api/profile/[handle]/hub/[key] reads the cookie session only; this is the same read
 * (lib/profile/hub-data.ts readHubSection) for the signed-in member's own handle, so the app and the website
 * can never disagree. Never another member's: there is no handle parameter. Reputation also carries the rank
 * ladder and how to rank up (lib/social/reputation.ts).
 */
export async function GET(request: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!isAppHubKey(key)) return fail("not_found", "Unknown section.");
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to see this.");
  try {
    if (key === "health") {
      // the website reads the cookie user; here the full auth record comes by id
      const { data } = await createAdminClient().auth.admin.getUserById(user.id);
      const health = data.user ? await getProfileHealth(data.user).catch(() => null) : null;
      return noStore(ok({ key, health }));
    }
    const { data: row } = await createAdminClient().from("profiles").select("handle").eq("id", user.id).maybeSingle();
    const handle = (row?.handle as string | null) ?? null;
    if (!handle) return fail("not_found", "Pick a handle on frenzsave.com to finish your profile.");
    if (key === "achievements") {
      // your own list, always — not the visitor gate that hides the module until something is earned
      const own = await readOwnAchievements(handle, user.id);
      if (!own.ok) return fail("not_found", "This section isn't available.");
      return noStore(
        ok({
          key,
          achievements: own.achievements.map((a) => ({ id: a.def.id, title: a.def.title, description: a.def.description, category: a.def.category, rarity: a.def.rarity, iconKey: a.def.iconKey, target: a.def.target, earned: a.earned, progress: a.progress, value: a.value })),
        }),
      );
    }
    const read = await readHubSection(handle, key, user.id);
    if (!read.ok) return fail(read.status === 401 ? "unauthorized" : "not_found", "This section isn't available.");
    const p = read.payload;
    if (p.key === "reputation") {
      const r = p.reputation;
      const rank = (x: (typeof REPUTATION_RANKS)[number]) => ({ key: x.key, name: x.name, min: x.min, from: x.from, to: x.to });
      return noStore(
        ok({
          key,
          reputation: { score: r.score, trustIndex: r.trustIndex, progress: r.progress, toNext: r.toNext, rank: rank(r.rank), nextRank: r.nextRank ? rank(r.nextRank) : null },
          ranks: REPUTATION_RANKS.map(rank),
          ways: REPUTATION_WAYS.map((w) => ({ key: w.key, title: w.title, detail: w.detail, max: w.max })),
        }),
      );
    }
    return noStore(ok(p));
  } catch (e) {
    console.error("[app/profile/hub] read failed", { key, error: String(e).slice(0, 200) });
    return fail("internal", "Couldn't load this section.");
  }
}
