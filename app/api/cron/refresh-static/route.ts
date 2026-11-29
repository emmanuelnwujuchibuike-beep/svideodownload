import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Regenerate the static pages ON VERCEL right after a deploy (owner, 2026-11-05: "the Download page still doesn't have
 * this button like the landing page").
 *
 * The landing and /downloads are static: CI builds them on the GitHub runner, and whatever that build read is what
 * every visitor gets until the next regeneration (a day). The 11-05 builds served /downloads without the More from
 * Frenz Studio button while the runtime had the links. The deploy job now calls this once, as its last step, so both
 * pages are rebuilt by Vercel with live data — the same call an admin save already makes. Authorised like every cron
 * (lib/cron/auth.ts); one request per deploy, nothing on a schedule.
 */
/** The pages a deploy rebuilds on Vercel with live data — the landing and /downloads (their Studio links, notices). */
const REFRESHED = ["/", "/downloads"] as const;

async function run(request: Request) {
  if (!(await cronAuthorized(request))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  // ONLY the two pages this exists for (owner, 2026-11-29: "navigations are not fast anymore and loads forever"). It
  // used to drop EVERY cached page under the root layout after each deploy, so the first visit to each page waited for a
  // fresh build. On a day of many deploys that was most navigations.
  for (const path of REFRESHED) revalidatePath(path);
  return NextResponse.json({ ok: true, revalidated: REFRESHED });
}

export const POST = run;
export const GET = run;
