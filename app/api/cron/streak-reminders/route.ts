import { NextResponse } from "next/server";

import { cronAuthorized } from "@/lib/cron/auth";
import { runCampaigns } from "@/lib/notifications/campaigns/runner";
import { runChatReminders } from "@/lib/notifications/chat-reminders";
import { runHeldSummaries } from "@/lib/notifications/held-summary";
import { runStreakReminders } from "@/lib/streaks/reminders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Hourly streak-reminder sweep.
 *
 * 🔴 HOURLY, NOT "AT 2 PM". "2 PM" is 24 different instants — one per zone —
 * and a single daily run at a fixed UTC hour would reach one band of the world
 * and silently never fire for everyone else. Each run asks, per candidate, "is
 * it past 14:00 where THEY are, and have they been here today?"; the
 * once-per-day guarantee comes from `last_reminder_date`, not from the
 * schedule. See lib/streaks/reminders.ts.
 *
 * Authorised exactly like every other cron here — see lib/cron/auth.ts: the
 * `CRON_SECRET` env var, a database-backed token (`npm run cron:token`), or an
 * admin session for the manual "run now" case.
 *
 * NOT registered in vercel.json — the Hobby plan's two-cron budget is already
 * spent by `trending` and `profile-snapshots` (same situation as
 * `wallpaper-reminder` and `digest`). Trigger it from whichever external
 * scheduler covers the other unregistered crons, hourly:  0 * * * *
 */

async function run(request: Request) {
  if (!(await cronAuthorized(request))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  /*
    🔴 EVERY STEP IS BOUNDED (owner, 2026-11-05: "I got a cron streak failing earlier today" — the morning Supabase was
    slow after the restore). The streak and held-summary steps had no cap, and the chat/campaign step could take
    another 35 s, inside a 60 s function: a slow database pushed the run past 60 s (killed, 504) or one throw failed it
    (500). Now: streaks 18 s, held summaries 5 s, chat/campaigns 30 s — 53 s at most — and a step that fails reports
    itself in the body. A failed STREAK step still answers 503, so a real problem still alerts.
  */
  const streaks = await withCap(runStreakReminders().catch(() => ({ error: "streak run failed" })), STREAK_CAP_MS, "streak run timed out");
  /*
    Feature 20 "deliver later": the held-push summary rides on this SAME hourly
    invocation rather than a cron of its own — zero added function invocations
    (hard law: nothing may cost money while nobody is looking). Isolated: a
    failure here never changes the streak result.
  */
  const held = await withCap(runHeldSummaries().catch(() => null), HELD_CAP_MS, "held summaries timed out");
  /*
    2026-11-03 (Smart Notification Engine, Phase 2): the 48-hour unread chat reminder rides this same hourly
    invocation — no new schedule. It does nothing at all unless an admin has made its campaign row 'active'
    (lib/notifications/chat-reminders.ts). Run LAST and isolated: its own catch and its own wall-clock cap, so
    a failure, a throw or a slow database here can never change the streak or held-summary result above.
  */
  /*
    Phase 4: the admin-activated marketing campaigns ride the same run, AFTER the streaks (the daily cap lets a
    streak push win the day) and alongside the chat reminder — each with its own catch and its own cap, so neither
    can change the other's result. Nothing happens unless an admin has activated a campaign.
  */
  const [chatReminders, campaigns] = await Promise.all([
    withCap(runChatReminders({ budgetMs: CHAT_REMINDER_BUDGET_MS }).catch(() => ({ error: "chat reminder run failed" })), CHAT_REMINDER_CAP_MS, "chat reminder run timed out"),
    withCap(runCampaigns({ budgetMs: CHAT_REMINDER_BUDGET_MS }).catch(() => ({ error: "campaign run failed" })), CHAT_REMINDER_CAP_MS, "campaign run timed out"),
  ]);
  const streakFailed = !!streaks && typeof streaks === "object" && "error" in streaks;
  return NextResponse.json({ ...streaks, heldSummaries: held, chatReminders, campaigns }, { status: streakFailed ? 503 : 200 });
}

/** The reminder stops starting new conversations after this … */
const CHAT_REMINDER_BUDGET_MS = 20_000;
/** … and the route stops waiting for it after this, well inside the route's 60 s (vercel.json). */
const CHAT_REMINDER_CAP_MS = 30_000;
/** the streak pass and the held summaries — 18 + 5 + 30 = 53 s, inside the route's 60 s */
const STREAK_CAP_MS = 18_000;
const HELD_CAP_MS = 5_000;

async function withCap<T>(work: Promise<T>, ms: number, label: string): Promise<T | { error: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<{ error: string }>((resolve) => (timer = setTimeout(() => resolve({ error: label }), ms)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const GET = run;
export const POST = run;
