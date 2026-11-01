import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FRIENDS_PROMPT_AFTER_POSTS, FRIENDS_PROMPT_COOLDOWN_MS, FRIENDS_PROMPT_PER_DAY, localDay, mayShowFriendsPrompt, parseFriendsPrompt, recordFriendsPrompt } from "./friends-prompt-cadence";

/*
  Owner, 2026-11-01: the Feed's Discover card is replaced by the Add friends section, after the 5th post — first "twice a
  day … 8 hours", then the same day: "should show 5 times a day every 3 hours cool down".
*/
const H = 60 * 60 * 1000;
// a fixed local early morning, so "the same day" is unambiguous across five showings
const early = new Date(2026, 10, 2, 6, 0, 0).getTime();

describe("the Feed's Add friends: five a day, 3 hours apart", () => {
  it("the numbers are the owner's", () => {
    expect(FRIENDS_PROMPT_AFTER_POSTS).toBe(5);
    expect(FRIENDS_PROMPT_PER_DAY).toBe(5);
    expect(FRIENDS_PROMPT_COOLDOWN_MS).toBe(3 * H);
  });

  it("one, then nothing for 3 hours, then the next — five times, then nothing more that day", () => {
    let s = null as ReturnType<typeof recordFriendsPrompt> | null;
    for (let n = 0; n < 5; n++) {
      const at = early + n * 3 * H;
      if (s) expect(mayShowFriendsPrompt(s, at - 1)).toBe(false);
      expect(mayShowFriendsPrompt(s, at)).toBe(true);
      s = recordFriendsPrompt(s, at);
    }
    expect(s!.count).toBe(5);
    // 18:00 + 3 h = 21:00, still the same day: the sixth is refused
    expect(mayShowFriendsPrompt(s, early + 15 * H)).toBe(false);
  });

  it("a new day starts the count again, but still waits out the cooldown", () => {
    const late = new Date(2026, 10, 2, 23, 0, 0).getTime();
    const s = { day: localDay(late), count: 5, last: late };
    // 01:00 the next day: a new day, but only 2 hours since the last one
    expect(mayShowFriendsPrompt(s, late + 2 * H)).toBe(false);
    expect(mayShowFriendsPrompt(s, late + 3 * H)).toBe(true);
    expect(recordFriendsPrompt(s, late + 3 * H)).toMatchObject({ day: localDay(late + 3 * H), count: 1 });
  });

  it("has teeth: a sixth showing on the same day is refused even after the cooldown", () => {
    const five = { day: localDay(early + 14 * H), count: 5, last: early + 10 * H };
    expect(mayShowFriendsPrompt(five, early + 14 * H)).toBe(false);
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
    // in the flow, and its own height (2026-11-01: a screen-tall, centred page left "too much space at the top and bottom")
    const inFlow = (src: string) => /<section/.test(src) && !/createPortal|aria-modal|aria-label="Close"|overflow = "hidden"|fixed inset-0|min-h-\[100dvh\]|justify-center border-b/.test(src);
    expect(inFlow(page)).toBe(true);
    expect(mark).toMatch(/<div ref=\{ref\}>\{people \? <FriendsPromptPage people=\{people\} \/> : null\}<\/div>/);
    expect(inFlow(`${page}\n<div role="dialog" aria-modal="true" className="fixed inset-0" />`)).toBe(false);
  });
});
