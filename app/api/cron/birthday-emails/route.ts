import { NextResponse } from "next/server";

import { sendBirthdayEmails } from "@/lib/birthday/birthday-emails";
import { cronAuthorized } from "@/lib/cron/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Daily at 08:00 UTC (.github/workflows/cron-birthday-emails.yml): the birthday email to every member whose birthday is
 * today (owner, 2026-12-10). One request a day — nothing runs while nobody is looking. lib/birthday/birthday-emails.ts.
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const result = await sendBirthdayEmails();
  return NextResponse.json({ ok: true, ...result });
}

export const GET = run;
export const POST = run;
