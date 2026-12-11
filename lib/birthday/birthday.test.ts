import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { birthdayDaysOn, birthMonthDay } from "./birthday";

describe("birthday dates", () => {
  it("keeps only the month and day", () => {
    expect(birthMonthDay(new Date(Date.UTC(1999, 11, 10)))).toEqual({ month: 12, day: 10 });
  });

  it("finds today's birthdays by the UTC date", () => {
    expect(birthdayDaysOn(new Date(Date.UTC(2026, 11, 10, 8)))).toEqual({ month: 12, days: [10] });
  });

  it("celebrates 29 February on the 28th in a year without one", () => {
    expect(birthdayDaysOn(new Date(Date.UTC(2027, 1, 28)))).toEqual({ month: 2, days: [28, 29] });
    expect(birthdayDaysOn(new Date(Date.UTC(2028, 1, 28)))).toEqual({ month: 2, days: [28] });
    expect(birthdayDaysOn(new Date(Date.UTC(2028, 1, 29)))).toEqual({ month: 2, days: [29] });
  });
});

describe("wiring", () => {
  it("the age check saves the birthday, and the cron is authorised and scheduled", () => {
    expect(readFileSync("lib/age/server.ts", "utf8")).toMatch(/saveBirthday\(userId, checked\.dob\)/);
    expect(readFileSync("app/api/cron/birthday-emails/route.ts", "utf8")).toContain("cronAuthorized(request)");
    expect(readFileSync(".github/workflows/cron-birthday-emails.yml", "utf8")).toContain("/api/cron/birthday-emails");
  });

  it("the migration never stores the year", () => {
    const sql = readFileSync("supabase/migrations/0341_member_birthdays.sql", "utf8");
    expect(sql).toMatch(/birth_month/);
    expect(sql).not.toMatch(/birth_year|date_of_birth\s+date/);
  });
});
