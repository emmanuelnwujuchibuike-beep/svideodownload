import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";
import { runCampaigns } from "@/lib/notifications/campaigns/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One campaign pass with a long budget (owner, 2026-11-05: "make everybody receive it now — the email and push"). The
 * hourly run stops after ~20 s (about 30 emails); this one runs 50 s, and can be called again until `sent` is 0. The
 * same rules as every run: each member's own account, one message per 5 hours, their local daytime, their own opt-outs,
 * and the ledger (0322) never sends one occurrence twice. Authorised like every cron (CRON_SECRET).
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const r = await runCampaigns({ budgetMs: 50_000 });
  const sent = r.campaigns.reduce((n, c) => n + c.sent.push + c.sent.email, 0);
  return NextResponse.json({ sent, truncated: r.truncated, ms: r.ms, campaigns: r.campaigns });
}

export const POST = run;
