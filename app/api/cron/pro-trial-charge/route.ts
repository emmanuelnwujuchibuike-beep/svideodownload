import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";
import { convertDueTrials } from "@/lib/trial/conversion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The Pro trial charge, EVERY MINUTE (owner, 2026-12-10: "Paystack should deduct instantly on 3 days, exactly the time
 * the trial started ... not even for 1 minute"). Vercel Cron, not GitHub: GitHub ran the 10-minute reconcile only 3-4
 * times a day, so a trial ending at 06:31 was charged at 18:37.
 *
 * Nothing due (almost every minute): three small indexed reads and no Paystack call. Due: the saved card is charged;
 * declined → Free at once and retried every 6 h for 7 days (0345). Idempotent with ai-reconcile, which runs the same sweep.
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const out = await convertDueTrials({ limit: 10, budgetMs: 45_000 }).catch(() => ({ error: "pro trial conversion failed" }));
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}

export const GET = run;
export const POST = run;
