import "server-only";

import { emailMember } from "@/lib/email/member-email";
import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

import { birthdayDaysOn, birthMonthDay } from "./birthday";

/**
 * 🔴 THE AUTOMATIC BIRTHDAY EMAIL (owner, 2026-12-10: "I want users to receive automatic birthday email on their birthday,
 * users who set up date of birth"). Migration 0341 keeps the MONTH and DAY a member gave (never the year); the daily cron
 * (app/api/cron/birthday-emails) emails everyone whose birthday is today, once a year at most.
 *
 *   · "today" is the UTC date the cron runs on (08:00 UTC) — a member far east or west may get it a few hours early or late
 *   · a 29 February birthday is celebrated on 28 February in a year that has no 29th
 *   · each member is CLAIMED first (last_emailed_year set only if it was not this year), then emailed — a retried run or two
 *     runs at once never send twice
 *   · optional email ("birthday" in lib/email/consent.ts): the member's email switch and the unsubscribe link stop it
 */

/** Saves the month and day of a date of birth the member just gave. Never throws, never blocks the age check. */
export async function saveBirthday(userId: string, dob: Date): Promise<void> {
  try {
    const { month, day } = birthMonthDay(dob);
    const { error } = await createAdminClient()
      .from("member_birthdays")
      .upsert({ user_id: userId, birth_month: month, birth_day: day, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    // before migration 0341 runs the table is missing: the age check goes on exactly as before
    if (error && !/schema cache|does not exist/i.test(error.message)) console.error("[birthday] save failed", error.message.slice(0, 160));
  } catch (e) {
    console.error("[birthday] save failed", String(e).slice(0, 160));
  }
}

/** One run's cap: far above a day's birthdays at today's size, and inside the route's 60 s. */
const RUN_CAP = 2_000;
const PARALLEL = 5;

export interface BirthdayRun {
  due: number;
  sent: number;
  skipped: number;
  failed: number;
  capped: boolean;
  error?: string;
}

export async function sendBirthdayEmails(now: Date = new Date()): Promise<BirthdayRun> {
  const db = createAdminClient();
  const year = now.getUTCFullYear();
  const days = birthdayDaysOn(now);
  const read = await paginatedSelect<{ user_id: string; last_emailed_year: number | null }>(
    (from, to) =>
      db
        .from("member_birthdays")
        .select("user_id, last_emailed_year")
        .eq("birth_month", days.month)
        .in("birth_day", days.days)
        .or(`last_emailed_year.is.null,last_emailed_year.lt.${year}`)
        .order("user_id")
        .range(from, to),
    RUN_CAP,
  );
  const out: BirthdayRun = { due: read.rows.length, sent: 0, skipped: 0, failed: 0, capped: read.capped };
  if (read.error) out.error = read.error.message.slice(0, 160);

  const one = async (userId: string) => {
    // claim: only one run gets this member this year
    const { data: claimed, error } = await db
      .from("member_birthdays")
      .update({ last_emailed_year: year })
      .eq("user_id", userId)
      .or(`last_emailed_year.is.null,last_emailed_year.lt.${year}`)
      .select("user_id");
    if (error || !claimed?.length) {
      out.skipped++;
      return;
    }
    const { data: p } = await db.from("profiles").select("display_name, handle").eq("id", userId).maybeSingle();
    const prof = p as { display_name?: string | null; handle?: string | null } | null;
    const name = (prof?.display_name || prof?.handle || "").trim().split(/\s+/)[0] ?? "";
    const result = await emailMember(
      userId,
      {
        subject: name ? `Happy birthday, ${name}!` : "Happy birthday from Frenz!",
        heading: name ? `Happy birthday, ${name}!` : "Happy birthday!",
        intro: "Everyone at Frenz wishes you a wonderful day and a great year ahead.",
        body: "Thank you for being part of Frenz. Enjoy your day!",
        ctaLabel: "Open Frenz",
        ctaPath: "/",
      },
      "birthday");
    if (result === "sent") out.sent++;
    else if (result === "skipped") out.skipped++;
    else {
      out.failed++;
      // not delivered: give the claim back so a later run today can try again
      await db.from("member_birthdays").update({ last_emailed_year: year - 1 }).eq("user_id", userId).eq("last_emailed_year", year);
    }
  };

  const ids = read.rows.map((r) => r.user_id);
  for (let i = 0; i < ids.length; i += PARALLEL) await Promise.all(ids.slice(i, i + PARALLEL).map(one));
  return out;
}
