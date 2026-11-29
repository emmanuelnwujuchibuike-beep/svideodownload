/**
 * When the "Earn credits" modal may show.
 *
 * 🔴 2026-11-29 (owner: "the earn credit shows once a week during the 3rd download completed and they shouldn't show at
 * the time" — with the download card): ONCE A WEEK, on the 3rd COMPLETED download since it last showed. Not while a
 * download is preparing (the 2026-10-15 rule), not once a day (the 2026-10-12 rule).
 *
 * Stored per browser (localStorage, guests included) as one small record: completed downloads counted since it last
 * showed, and when that was. "Shown" is written only when the modal actually opens — if the download card or an ad was
 * in the way, the next completed download tries again. Pure: the trigger reads and writes, this decides.
 */
export const WEEKLY_AT = 3;
export const WEEK_KEY = "frenz:referral-week";
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export interface WeekState {
  /** completed downloads since it last showed */
  count: number;
  /** when it last opened (ms), or null */
  shownAt: number | null;
}

/** One completed download → the new record, and whether the modal should open now. */
export function countCompleted(prev: WeekState | null, now: Date): { state: WeekState; due: boolean } {
  const t = now.getTime();
  const shownAt = prev?.shownAt ?? null;
  // shown less than a week ago: nothing counts toward the next one yet
  if (shownAt !== null && t - shownAt < WEEK_MS) return { state: { count: 0, shownAt }, due: false };
  const state: WeekState = { count: (prev?.count ?? 0) + 1, shownAt };
  return { state, due: state.count >= WEEKLY_AT };
}

/** The modal opened: the week starts now and the count starts again. */
export function markShown(now: Date): WeekState {
  return { count: 0, shownAt: now.getTime() };
}

/** Parse whatever is stored; anything malformed counts as a fresh start. */
export function readWeek(raw: string | null): WeekState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<WeekState>;
    if (typeof v.count !== "number" || !Number.isFinite(v.count) || v.count < 0) return null;
    const shownAt = typeof v.shownAt === "number" && Number.isFinite(v.shownAt) ? v.shownAt : null;
    return { count: Math.floor(v.count), shownAt };
  } catch {
    return null;
  }
}

/**
 * "I understood — don't show this again this week" (owner, 2026-10-15). 2026-11-29 (owner: "earn credits show once a
 * week when closed"): Skip and Escape write it too — closing the modal in any way snoozes it for a week.
 */
export const SNOOZE_KEY = "frenz:referral-snooze-until";
export const SNOOZE_DAYS = 7;

export function snoozeUntil(now: Date): number {
  return now.getTime() + SNOOZE_DAYS * 24 * 60 * 60 * 1000;
}

/** True while a stored snooze deadline is still in the future; malformed or absent → not snoozed. */
export function isSnoozed(raw: string | null, now: Date): boolean {
  const t = raw ? Number(raw) : NaN;
  return Number.isFinite(t) && t > now.getTime();
}
