/** The birthday email's date rules (lib/birthday/birthday-emails.ts) — pure, so they are tested on their own. */

/** The month (1–12) and day of a date of birth — the only parts kept (migration 0341), never the year. */
export function birthMonthDay(dob: Date): { month: number; day: number } {
  return { month: dob.getUTCMonth() + 1, day: dob.getUTCDate() };
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Whose birthday is on this UTC date: its month and day — and on 28 February of a year with no 29th, the 29th too. */
export function birthdayDaysOn(now: Date): { month: number; days: number[] } {
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  return { month, days: month === 2 && day === 28 && !isLeap(now.getUTCFullYear()) ? [28, 29] : [day] };
}
