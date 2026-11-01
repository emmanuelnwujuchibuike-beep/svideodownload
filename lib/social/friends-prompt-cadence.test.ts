import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FRIENDS_PROMPT_AFTER_POSTS, FRIENDS_PROMPT_COOLDOWN_MS, FRIENDS_PROMPT_PER_DAY, localDay, mayShowFriendsPrompt, parseFriendsPrompt, recordFriendsPrompt } from "./friends-prompt-cadence";

/*
  Owner, 2026-11-01: the Feed's Discover card is replaced by the Add friends section, full screen and swipeable, "after a
  user scroll pass 5 feeds and shows only twice a day … cools down after 8 hours and show the second for the day after
  8 hours".
*/
const H = 60 * 60 * 1000;
// a fixed local morning, so "the same day" is unambiguous
const morning = new Date(2026, 10, 2, 8, 0, 0).getTime();

describe("the full-screen Add friends: twice a day, 8 hours apart", () => {
  it("the numbers are the owner's", () => {
    expect(FRIENDS_PROMPT_AFTER_POSTS).toBe(5);
    expect(FRIENDS_PROMPT_PER_DAY).toBe(2);
    expect(FRIENDS_PROMPT_COOLDOWN_MS).toBe(8 * H);
  });

  it("first, then nothing for 8 hours, then the second, then nothing more that day", () => {
    expect(mayShowFriendsPrompt(null, morning)).toBe(true);
    const one = recordFriendsPrompt(null, morning);
    expect(mayShowFriendsPrompt(one, morning + 1 * H)).toBe(false);
    expect(mayShowFriendsPrompt(one, morning + 8 * H - 1)).toBe(false);
    expect(mayShowFriendsPrompt(one, morning + 8 * H)).toBe(true);
    const two = recordFriendsPrompt(one, morning + 8 * H);
    expect(two.count).toBe(2);
    // 16:00 + 8 h is midnight — the rest of THIS day is closed
    expect(mayShowFriendsPrompt(two, morning + 15 * H)).toBe(false);
  });

  it("a new day starts the count again, but still waits out the cooldown", () => {
    const late = new Date(2026, 10, 2, 22, 0, 0).getTime();
    const s = recordFriendsPrompt(recordFriendsPrompt(null, late - 9 * H), late);
    expect(s.count).toBe(2);
    // 01:00 the next day: a new day, but only 3 hours since the last one
    expect(mayShowFriendsPrompt(s, late + 3 * H)).toBe(false);
    expect(mayShowFriendsPrompt(s, late + 8 * H)).toBe(true);
    expect(recordFriendsPrompt(s, late + 8 * H)).toMatchObject({ day: localDay(late + 8 * H), count: 1 });
  });

  it("has teeth: a third showing on the same day is refused even after the cooldown", () => {
    const three = { day: localDay(morning), count: 2, last: morning - 9 * H };
    expect(mayShowFriendsPrompt(three, morning)).toBe(false);
  });

  it("a malformed stored value is 'never shown', not a crash", () => {
    expect(parseFriendsPrompt("{oops")).toBeNull();
    expect(parseFriendsPrompt(JSON.stringify({ day: 1 }))).toBeNull();
    expect(parseFriendsPrompt(JSON.stringify({ day: "2026-11-02", count: 1, last: 5 }))).toEqual({ day: "2026-11-02", count: 1, last: 5 });
  });
});

describe("the Feed wires it in place of the Discover card", () => {
  const feed = readFileSync("features/feed/smart-feed.tsx", "utf8");
  const mark = readFileSync("features/feed/friends-prompt-mark.tsx", "utf8");
  it("no Spark card between posts any more; the mark sits after the 5th post and respects Quiet Mode", () => {
    expect(feed).toMatch(/buildSmartStream\(items, \{ balance: false, adEvery: adInterval \}\)/);
    expect(feed).toMatch(/\[FRIENDS_PROMPT_AFTER_POSTS - 1\]\?\.item\.id/);
    expect(feed).toMatch(/<FriendsPromptMark key="friends-prompt" enabled=\{!quietMode\} \/>/);
  });
  it("asks for suggestions only as the reader nears the slot and only when allowed; only a shown page counts", () => {
    // nothing is fetched before the cadence check
    const prepare = mark.slice(mark.indexOf("const prepare = async"));
    expect(prepare.indexOf("mayShowFriendsPrompt")).toBeLessThan(prepare.indexOf("fetch("));
    // empty, or already scrolled past (it would push the page): not inserted and not counted
    expect(prepare).toMatch(/if \(!found\.length \|\| el\.getBoundingClientRect\(\)\.top < 0\) return;\s*try \{\s*localStorage\.setItem\(KEY/);
    expect(mark).toMatch(/rootMargin: READY_AHEAD/);
  });

  // owner, 2026-11-01, on the first version: "too intrusive … it should show as a page … scrollable feed not a card"
  it("is a page in the feed's own flow — no pop-up, no close button, no scroll lock (teeth: the sheet fails)", () => {
    const page = readFileSync("features/feed/friends-prompt-page.tsx", "utf8");
    const inFlow = (src: string) => /min-h-\[100dvh\]/.test(src) && !/createPortal|aria-modal|aria-label="Close"|overflow = "hidden"|fixed inset-0/.test(src);
    expect(inFlow(page)).toBe(true);
    expect(mark).toMatch(/<div ref=\{ref\}>\{people \? <FriendsPromptPage people=\{people\} \/> : null\}<\/div>/);
    expect(inFlow(`${page}\n<div role="dialog" aria-modal="true" className="fixed inset-0" />`)).toBe(false);
  });
});
