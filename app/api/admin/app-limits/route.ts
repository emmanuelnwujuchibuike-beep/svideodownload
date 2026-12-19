import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import { getAppLimits, MAX_MONTHLY_SAVES, setAppLimits } from "@/lib/downloads/app-limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const admobUnit = z
  .string()
  .trim()
  .max(80)
  .refine((v) => v === "" || /^ca-app-pub-\d{10,20}\/\d{6,14}$/.test(v), "An AdMob rewarded unit id looks like ca-app-pub-1234567890123456/1234567890.");

const schema = z.object({
  freeMonthlySaves: z.number().int().min(0).max(MAX_MONTHLY_SAVES),
  rewardAdRequired: z.boolean(),
  admobIosRewardedUnit: admobUnit,
  admobAndroidRewardedUnit: admobUnit,
  requireAdmobSsv: z.boolean(),
  campaignFallback: z.boolean(),
  campaignMinSeconds: z.number().int().min(5).max(60),
});

/** Admin-only: the app's own save limits and reward ad (0365). The website's limits are a different form. */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ ok: true, settings: await getAppLimits() });
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid settings." }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, settings: await setAppLimits(parsed.data) });
  } catch {
    return NextResponse.json({ error: "Couldn't save." }, { status: 500 });
  }
}
