import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  Owner 2026-12-01: "the free trial only shows for Nigeria, Ghana or any Paystack accepted country and not everyone …
  countries without free trial should not show the free trial button, and VPN shouldn't be able to change the location".
*/
let paystackCountries: unknown = ["NG", "UK", "GH", "US"];
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiPlans: { wallet: { paystackCountries } } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { trialMarkets } = await import("./engine");

describe("where the trial is offered", () => {
  it("every country on the admin's Paystack list, plus the trial's own; UK is read as GB", async () => {
    expect((await trialMarkets({ markets: ["NG"] })).sort()).toEqual(["GB", "GH", "NG", "US"]);
  });
  it("a country on neither list is not a trial market", async () => {
    const m = await trialMarkets({ markets: ["NG"] });
    for (const c of ["FR", "IN", "KE", ""]) expect(m).not.toContain(c);
  });
  it("the Paystack list unreadable → the trial's own markets only (never everyone)", async () => {
    paystackCountries = "not a list";
    expect(await trialMarkets({ markets: ["NG"] })).toEqual(["NG"]);
    paystackCountries = ["NG", "UK", "GH", "US"];
  });
});

describe("🔴 a VPN cannot change the trial's country", () => {
  const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  it("the offer and the start both read the DEVICE-first region, never the raw IP country", () => {
    expect(src("app/api/payments/options/route.ts")).toContain("proTrialOffer(limitRegion(request.headers).country)");
    expect(src("app/api/trial/start/route.ts")).toContain("limitRegion(request.headers).country");
    expect(src("app/api/trial/start/route.ts")).not.toContain("paymentCountry(");
  });
  it("the device reports its zone before every trial read and start", () => {
    expect(src("features/monetization/use-trial-offer.ts")).toContain("rememberDeviceZone();");
    expect(src("features/monetization/pro-trial/trial-adapter.ts")).toContain("rememberDeviceZone();");
    expect(src("features/ai/wallet/payment-provider-picker.tsx")).toContain("rememberDeviceZone();");
  });
});
