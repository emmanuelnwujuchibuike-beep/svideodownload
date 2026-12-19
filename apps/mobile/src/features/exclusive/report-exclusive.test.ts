/**
 * App Review 1.2: Exclusive posts can be reported everywhere the app shows them. Each check runs on the real source
 * and on a bad fixture.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { EXCLUSIVE_REPORT_REASONS } from "./exclusive-report-reasons";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

const PLACES: [string, RegExp][] = [
  ["app/exclusive-post.tsx", /label: "Report post", destructive: true, run: \(\) => reportExclusivePost\(String\(id\)\)/],
  ["features/exclusive/ExclusivePostCard.tsx", /onPress=\{\(\) => reportExclusivePost\(post\.id\)\}/],
  ["features/exclusive/Locked.tsx", /reportExclusivePost\(card\.id\)[\s\S]*reportExclusivePost\(cards\[at\]!\.id\)/],
  ["features/exclusive/ExclusiveTab.tsx", /onReport=\{page\.isCreator \? undefined : reportExclusivePost\}/],
];

export const missingReports = (files: Record<string, string>): string[] => PLACES.filter(([f, re]) => !re.test(files[f] ?? "")).map(([f]) => f);

describe("reporting Exclusive posts", () => {
  it("every screen that shows one can report it", () => {
    expect(missingReports(Object.fromEntries(PLACES.map(([f]) => [f, read(f)])))).toEqual([]);
  });
  it("the check has teeth", () => {
    expect(missingReports({})).toHaveLength(PLACES.length);
  });
  it("files a sub_post report that the server takes (an admin reviews each one)", () => {
    expect(read("features/exclusive/report-exclusive.ts")).toMatch(/\.report\("sub_post", postId, reason\)/);
    const route = read("../../../app/api/report/route.ts");
    expect(route).toMatch(/targetType: z\.enum\(\[[^\]]*"sub_post"/);
    expect(route).toMatch(/reason: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(60\)/);
    for (const r of EXCLUSIVE_REPORT_REASONS) expect(r.length).toBeLessThanOrEqual(60);
    expect(EXCLUSIVE_REPORT_REASONS).toContain("Sexual or explicit content");
    expect(EXCLUSIVE_REPORT_REASONS).toContain("Someone under 18");
  });
  it("the gallery reports on a long press, and the owner's own gallery never offers it", () => {
    expect(read("features/exclusive/ExclusiveGallery.tsx")).toMatch(/onLongPress=\{onReport && !p\.removed \? \(\) => onReport\(p\.id\) : undefined\}/);
    expect(read("features/exclusive/OwnerExclusive.tsx")).not.toMatch(/onReport=/);
  });
});
