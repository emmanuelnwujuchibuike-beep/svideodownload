import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DISAPPEAR_CHOICES, disappearLabel, REPORT_REASONS } from "./options-spec";

const web = (p: string) => readFileSync(resolve(__dirname, "../../../../../", p), "utf8");

describe("chat options match the website", () => {
  it("disappearing-message periods", () => {
    const src = web("features/social/thread-options-sheet.tsx");
    const block = /DISAPPEAR_OPTIONS[^=]*=\s*\[([\s\S]*?)\];/.exec(src)?.[1] ?? "";
    const site = [...block.matchAll(/label:\s*"([^"]+)",\s*seconds:\s*([\d_]+|null)/g)].map((m) => ({ label: m[1], seconds: m[2] === "null" ? null : Number(m[2]!.replace(/_/g, "")) }));
    expect(site.length).toBeGreaterThan(1);
    expect(DISAPPEAR_CHOICES).toEqual(site);
  });
  it("report reasons", () => {
    const src = web("features/social/report-sheet.tsx");
    const line = /const REASONS = \[([^\]]*)\]/.exec(src)?.[1] ?? "";
    expect([...line.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...REPORT_REASONS]);
  });
  it("labels a custom period by its days", () => {
    expect(disappearLabel(null)).toBe("Off");
    expect(disappearLabel(604_800)).toBe("7 days");
    expect(disappearLabel(12 * 86_400)).toBe("12 days");
    expect(disappearLabel(86_400 * 1.2)).toBe("1 day");
  });
});
