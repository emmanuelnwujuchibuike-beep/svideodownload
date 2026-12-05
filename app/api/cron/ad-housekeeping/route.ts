import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { runAdHousekeeping } from "@/lib/ads-platform/housekeeping";
import { cronAuthorized } from "@/lib/cron/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Ad Platform Part 8: hourly ad housekeeping (retention, blocklist rescan,
 * asset cleanup, and one deduped admin alert for open flags). Authorised like
 * every cron here (lib/cron/auth.ts). Clocked by
 * .github/workflows/cron-ad-housekeeping.yml, because the Vercel cron slots
 * are spent.
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const out = await runAdHousekeeping(createAdminClient());
  /*
    0325: regenerate the ad site's pages (ad.frenzsave.com — app/ads-site) every hour, on the live server where the service key exists. The GitHub build has no
    service key (it is read at runtime only), so the build-time page has its prices but no trial, audience or case
    studies until this first runs. Best effort: the page also regenerates by itself every hour.
  */
  try {
    revalidatePath("/ads-site", "layout");
  } catch {
    /* the page's own hourly regeneration is the backstop */
  }
  return NextResponse.json(out);
}

export const GET = run;
export const POST = run;
