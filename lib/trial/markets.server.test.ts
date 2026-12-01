import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/*
  Owner 2026-12-01: "the free trial only shows for Nigeria, Ghana or any Paystack accepted country and not everyone …
  countries without free trial should not show the free trial button, and VPN shouldn't be able to change the location".
*/
const paystackCountries: unknown = ["NG", "UK", "GH", "US"];
vi.mock("@/lib/landing/settings", () => ({ getLandingSettings: async () => ({ frenzAiPlans: { wallet: { paystackCountries } } }) }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

const { trialMarkets } = await import("./engine");

describe("where the trial is offered (owner 12-01: \"only for Nigeria or set by admin\")", () => {
  it("exactly the trial's own countries — never the Paystack country list", async () => {
    expect(await trialMarkets({ markets: ["NG"] })).toEqual(["NG"]);
    expect((await trialMarkets({ markets: ["NG", "GH"] })).sort()).toEqual(["GH", "NG"]);
    // the Paystack list (NG, UK, GH, US in the mock) adds nothing
    expect(await trialMarkets({ markets: ["NG"] })).not.toContain("US");
  });
  it("UK typed by an admin is read as GB", async () => {
    expect(await trialMarkets({ markets: ["UK"] })).toEqual(["GB"]);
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
