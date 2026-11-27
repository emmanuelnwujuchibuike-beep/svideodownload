import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { trialOff } from "./trial-notice";

/*
  Owner, 2026-11-27 (screenshots: "Estimated total $12", "Review and pay · Total $12"): "make the ad estimated and
  checkout of users who haven't used their free trial show minus their free trial balance and not the full payment
  amount."
*/
const eligible = { eligible: true, creditCents: 500, reason: null };

describe("the unused free trial comes off what they see before checkout", () => {
  it("$12 with a $5 credit shows $7; a credit bigger than the total makes it free, never negative", () => {
    expect(1200 - trialOff(eligible, 1200, false)).toBe(700);
    expect(500 - trialOff({ ...eligible, creditCents: 2000 }, 500, false)).toBe(0);
  });
  it("teeth: used / not eligible / guest / guaranteed-views campaign → the full price", () => {
    expect(trialOff({ eligible: false, creditCents: 500, reason: "used" }, 1200, false)).toBe(0);
    expect(trialOff(null, 1200, false)).toBe(0);
    expect(trialOff(eligible, 1200, true)).toBe(0);
  });
  it("the estimate, the review card and the pay bar all show it; the quote check still uses the FULL price", () => {
    const w = readFileSync(join(process.cwd(), "features/ads-platform/advertise-wizard.tsx"), "utf8");
    expect(w).toContain("const estTrial = est ? trialOff(trial, est.total, views) : 0;");
    expect(w).toContain("formatMoney(est.total - estTrial, est.currency)");
    expect(w).toContain(": est ? { total: est.total - estTrial, currency: est.currency } : null;");
    expect(w).toContain('<Row muted label="Free trial credit" value={`−${formatMoney(estTrial, est.currency)}`} />');
    // the server's quote is still compared with the full estimate — the trial is the known difference
    expect(w).toContain("if (quote.total + (quote.trialCreditMinor ?? 0) !== est.total || quote.currency !== est.currency) {");
  });
});
