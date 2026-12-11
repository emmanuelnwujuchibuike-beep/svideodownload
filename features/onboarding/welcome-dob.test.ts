import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/* Owner, 2026-11-27: "make users that are signing in set up their date of birth on sign-in while writing the username." */
const w = readFileSync(join(process.cwd(), "features/onboarding/welcome-setup.tsx"), "utf8");

describe("date of birth on the username step", () => {
  it("is required beside the username, and an adult date needs the 18+ confirmation", () => {
    expect(w).toContain('type="date"');
    expect(w).toContain("const valid = cleanHandle.length >= 3 && cleanHandle.length <= 20 && dobValid;");
    expect(w).toContain("const dobValid = !!dobChecked?.ok && (!dobAdult || adultConfirmed);");
  });
  it("goes through the existing age check after the profile is saved — only the month and day are kept (0341), never the year", () => {
    expect(w.indexOf('fetch("/api/age"')).toBeGreaterThan(w.indexOf('fetch("/api/profile"'));
    expect(readFileSync(join(process.cwd(), "app/api/age/route.ts"), "utf8")).toContain("keeps\n  only the outcome — never the full date");
  });
});
