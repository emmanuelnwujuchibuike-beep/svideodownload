import { NextResponse } from "next/server";

import { freeLimitsFor } from "@/lib/downloads/audience-limits-server";
import { limitRegion } from "@/lib/geo/limit-region";
import { getUserPlan } from "@/lib/monetization/plan";
import { peekDaily, peekWeekly } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Is this signed-in FREE member already at their daily or weekly download limit? (owner 2026-12-01: "during a limit the
  download button still pressed and showed an ad for 3 seconds before the modal — it should show the limit immediately,
  and load a few seconds after landing on accounts at their limit".) Read-only: it counts nothing and spends nothing —
  the download route is still what enforces. Pro / Business and anyone signed out answer { limited: false } (a guest's
  allowance is held on the device, lib/downloads/guest-gate.ts). Called at most once a few minutes per device.
*/
type Answer = { limited: false } | { limited: true; period: "day" | "week" };

const reply = (a: Answer) => NextResponse.json(a, { headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!(request.headers.get("cookie") ?? "").includes("-auth-token")) return reply({ limited: false });
  let userId: string | null = null;
  try {
    const { data } = await (await createClient()).auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) return reply({ limited: false });
  const plan = await getUserPlan(userId);
  if (plan !== "free") return reply({ limited: false });
  const limits = await freeLimitsFor({ signedIn: true, country: limitRegion(request.headers).country, userId });
  const key = `dl:u:${userId}`;
  const [day, week] = await Promise.all([peekDaily(key), limits.weeklyDownloads === null ? Promise.resolve(0) : peekWeekly(key)]);
  // the same rule the download route applies: 0 = no daily cap (consumeDaily), weekly null = none
  if (limits.weeklyDownloads !== null && week >= limits.weeklyDownloads) return reply({ limited: true, period: "week" });
  if (limits.downloads > 0 && day >= limits.downloads) return reply({ limited: true, period: "day" });
  return reply({ limited: false });
}
