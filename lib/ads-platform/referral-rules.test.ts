import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { cleanRefCode, commissionCents } from "./referral-rules";

const SQL = readFileSync("supabase/migrations/0325_ads_small_business.sql", "utf8");

describe("referral commission", () => {
  it("15% of what was really paid", () => {
    expect(commissionCents(2000, 1500)).toBe(300);
    expect(commissionCents(1200, 1500)).toBe(180);
  });

  it("rounds down, so the platform never pays a fraction of a cent extra", () => {
    expect(commissionCents(133, 1500)).toBe(19); // 19.95
    expect(commissionCents(1, 1500)).toBe(0);
  });

  it("follows the admin's rate", () => {
    expect(commissionCents(1000, 2000)).toBe(200);
    expect(commissionCents(1000, 0)).toBe(0);
  });

  it("a fully free trial pays nothing", () => {
    expect(commissionCents(0, 1500)).toBe(0);
    expect(commissionCents(-100, 1500)).toBe(0);
    expect(commissionCents(Number.NaN, 1500)).toBe(0);
  });

  it("the database uses the same rule, on the amount charged (teeth: the trial is already out of amount_cents)", () => {
    expect(SQL).toContain("floor(new.amount_cents::numeric * s.referral_commission_bp / 10000)::bigint");
    expect(SQL).toContain("referral_commission_bp integer not null default 1500");
    expect(SQL).toContain("referral_window_days integer not null default 90");
    expect(SQL).toContain("trial_credit_minor integer not null default 800");
  });

  it("a failure in the commission can never fail a payment", () => {
    const body = SQL.slice(SQL.indexOf("function public.ad_referral_on_attempt()"));
    expect(body.slice(0, body.indexOf("$$;"))).toMatch(/exception when others then\s+raise warning/);
  });
});

describe("referral codes from a link", () => {
  it("accepts the shape the database hands out, whatever the case", () => {
    expect(cleanRefCode("ab12cd34")).toBe("AB12CD34");
  });

  it("refuses anything else", () => {
    for (const bad of ["", null, undefined, "abc", "a b c d e f", "AB12CD34;drop", "x".repeat(17)]) expect(cleanRefCode(bad), String(bad)).toBeNull();
  });
});
