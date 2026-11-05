import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 🔴 A `py-*` / `p-*` beside a `pt-[…--frenz-safe-top…]` loses the safe area whenever the stylesheet holding the `py-*`
 * loads after the one holding the `pt-[…]` (2026-11-05: the chat header under the clock, padding-top 8px measured on
 * the owner's phone with a 59px inset). Use pb-* with the safe-area pt-[…], never py-* or p-*.
 */
const ROOTS = ["app", "features", "components"];
const BAD = /(?:^|\s)(?:py|p)-[\d.]+(?=\s)[^"`]*\spt-\[[^\]]*frenz-safe-top/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe("safe-area top padding cannot be overridden by a py-* in another stylesheet", () => {
  it("the guard catches the bad pattern", () => {
    expect(BAD.test(`"flex py-2 pl-1 pt-[calc(0.5rem+var(--frenz-safe-top))]"`)).toBe(true);
    expect(BAD.test(`"flex pb-2 pl-1 pt-[calc(0.5rem+var(--frenz-safe-top))]"`)).toBe(false);
  });
  it("no component pairs py-*/p-* with a safe-area pt-[…]", () => {
    const hits = ROOTS.flatMap(files).flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .map((l, i) => (BAD.test(l) ? `${f}:${i + 1}` : null))
        .filter((x): x is string => !!x),
    );
    expect(hits).toEqual([]);
  });
});
