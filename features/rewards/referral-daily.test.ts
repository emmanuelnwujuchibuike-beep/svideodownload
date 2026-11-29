import { describe, expect, it } from "vitest";

import { countCompleted, isSnoozed, markShown, readWeek, snoozeUntil, WEEK_MS, WEEKLY_AT, type WeekState } from "./referral-daily";

// owner, 2026-11-29: "the earn credit shows once a week during the 3rd download completed"
describe("referral modal — once a week, on the 3rd completed download", () => {
  const at = (d: number, h = 9) => new Date(2026, 10, d, h, 0, 0);
  it("the 1st and 2nd completed downloads do not show it; the 3rd does", () => {
    expect(WEEKLY_AT).toBe(3);
    const one = countCompleted(null, at(1));
    expect(one.due).toBe(false);
    const two = countCompleted(one.state, at(1, 10));
    expect(two.due).toBe(false);
    const three = countCompleted(two.state, at(1, 11));
    expect(three.due).toBe(true);
    expect(three.state.count).toBe(3);
  });

  it("🔴 once shown, nothing for a week — then the 3rd completed download after that shows it again", () => {
    const shown: WeekState = markShown(at(1));
    expect(shown).toEqual({ count: 0, shownAt: at(1).getTime() });
    // six days later: still nothing, however many downloads
    let s: WeekState = shown;
    for (let i = 0; i < 10; i++) {
      const r = countCompleted(s, at(7, 9 + i));
      expect(r.due).toBe(false);
      s = r.state;
    }
    // a week on: it counts again — 1, 2, then due on the 3rd
    const later = new Date(at(1).getTime() + WEEK_MS + 60_000);
    const a = countCompleted(s, later);
    const b = countCompleted(a.state, later);
    const c = countCompleted(b.state, later);
    expect([a.due, b.due, c.due]).toEqual([false, false, true]);
  });

  it("not shown yet (the download card or an ad was in the way) → the next completed download tries again", () => {
    expect(countCompleted({ count: 3, shownAt: null }, at(2)).due).toBe(true);
  });

  it("anything malformed in storage is a fresh start", () => {
    expect(readWeek("{oops")).toBeNull();
    expect(readWeek(JSON.stringify({ count: "x" }))).toBeNull();
    expect(readWeek(null)).toBeNull();
    expect(readWeek(JSON.stringify({ count: 2, shownAt: "no" }))).toEqual({ count: 2, shownAt: null });
  });
});

// owner, 2026-10-15: "I understood, don't show this again this week" — and since 2026-11-29 any close
describe("referral modal — the one-week snooze", () => {
  const now = new Date(2026, 9, 15, 9, 0, 0);
  it("is quiet for 7 days after it is closed, then back", () => {
    const until = String(snoozeUntil(now));
    expect(isSnoozed(until, now)).toBe(true);
    expect(isSnoozed(until, new Date(2026, 9, 21, 23, 0))).toBe(true);
    expect(isSnoozed(until, new Date(2026, 9, 22, 9, 1))).toBe(false);
  });
  it("nothing stored or malformed is not a snooze", () => {
    expect(isSnoozed(null, now)).toBe(false);
    expect(isSnoozed("soon", now)).toBe(false);
  });
});
