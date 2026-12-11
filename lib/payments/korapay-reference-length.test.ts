import { describe, expect, it } from "vitest";

import { isPlanReference } from "@/lib/ai/credits/plan-attempts";
import { KORAPAY_REFERENCE_MAX, KORAPAY_REFERENCE_PREFIX, korapayReferencePurpose, newKorapayReference } from "@/lib/payments/references";

const PURPOSES = Object.keys(KORAPAY_REFERENCE_PREFIX) as (keyof typeof KORAPAY_REFERENCE_PREFIX)[];

describe("Korapay references fit Korapay's 50-character limit (2026-12-11: deposits and top-ups were refused at 54)", () => {
  it.each(PURPOSES)("%s: minted at most 50 characters and parsed back to its purpose", (p) => {
    const ref = newKorapayReference(p);
    expect(ref.length).toBeLessThanOrEqual(KORAPAY_REFERENCE_MAX);
    expect(korapayReferencePurpose(ref)).toBe(p);
  });

  it("a dashed reference recorded before the fix still parses (its row can still settle)", () => {
    expect(korapayReferencePurpose("frenz_coin_dep_kp_a51350da-ee6d-4d79-8604-c2e8a9e30e73")).toBe("coin_deposit");
    expect(isPlanReference("frenz_ai_plan_kp_a51350da-ee6d-4d79-8604-c2e8a9e30e73")).toBe(true);
  });

  it("a new AI plan reference is still recognised as a plan reference", () => {
    expect(isPlanReference(newKorapayReference("ai_subscription"))).toBe(true);
  });

  it("teeth: a 54-character reference would fail the limit", () => {
    expect(`${KORAPAY_REFERENCE_PREFIX.coin_deposit}a51350da-ee6d-4d79-8604-c2e8a9e30e73`.length).toBeGreaterThan(KORAPAY_REFERENCE_MAX);
    expect(korapayReferencePurpose("frenz_coin_dep_kp_zz")).toBeNull();
  });
});
