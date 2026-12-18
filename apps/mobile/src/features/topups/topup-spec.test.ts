import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { COUNTRIES } from "./countries";
import { accountOk, billersOf, confirmText, defaultCountryIso3, isNigeriaUser, normalizeMobile, plansFor, priceText, searchCountries, TOPUP_COUNTRY, TOPUP_STAGE, TOPUP_TABS } from "./topup-spec";

const root = resolve(__dirname, "../../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const plan = (over: Record<string, unknown> = {}) =>
  ({ id: "1", name: "1,000 NGN", service: "airtime", category: "Airtime", operatorId: "1613", operatorName: "MTN Nigeria", countryIso3: "NGA", faceMinor: 100000, faceCurrency: "NGN", validity: null, description: null, recipient: "mobile_number", priceCents: 76, ...over }) as Parameters<typeof plansFor>[0][number];

describe("top-ups in the app (0358)", () => {
  it("normalises a number exactly as the server does", () => {
    const server = read("lib/topups/dtone-plans.ts");
    expect(server).toContain('replace(/[\\s().-]/g, "").replace(/^00/, "+")');
    expect(server).toContain("/^\\+[1-9][0-9]{6,14}$/");
    expect(normalizeMobile("+234 803 123-4567")).toBe("+2348031234567");
    expect(normalizeMobile("0044 7700 900123")).toBe("+447700900123");
    expect(normalizeMobile("08031234567")).toBeNull();
  });
  it("an account number is 1–90 characters and not only spaces", () => {
    expect(accountOk("4501234567")).toBe(true);
    expect(accountOk("   ")).toBe(false);
    expect(accountOk("x".repeat(91))).toBe(false);
  });
  it("plans are split by service, cheapest first; billers listed once each", () => {
    const ps = [plan({ id: "a", priceCents: 300 }), plan({ id: "b", priceCents: 100 }), plan({ id: "c", service: "data" })];
    expect(plansFor(ps, "airtime").map((p) => p.id)).toEqual(["b", "a"]);
    expect(plansFor(ps, "data").map((p) => p.id)).toEqual(["c"]);
    expect(billersOf([plan({ operatorId: "9", operatorName: "IKEDC" }), plan({ operatorId: "9" }), plan({ operatorId: "7", operatorName: "DStv" })]).map((b) => b.name)).toEqual(["IKEDC", "DStv"]);
  });
  it("the tabs, and wording that never talks about a code", () => {
    expect(TOPUP_TABS.map((t) => t.value)).toEqual(["airtime", "data", "bill", "history"]);
    for (const s of Object.values(TOPUP_STAGE)) expect(`${s.label} ${s.body}`).not.toMatch(/\bcode\b/i);
  });
  it("🔴 the confirm names the recipient in full and says a delivered top-up can't be returned", () => {
    const c = confirmText(plan(), "+2348031234567", "0.76 FC");
    expect(c.body).toContain("+2348031234567");
    expect(c.body).toMatch(/can't be returned/);
    expect(confirmText(plan({ service: "bill", recipient: "account_number" }), "4501234567", "5 FC").body).toContain("account 4501234567");
  });
  it("the ISO country list is complete and unique, and bill payment sends alpha-3", () => {
    expect(COUNTRIES.length).toBe(249);
    expect(new Set(COUNTRIES.map((c) => c[0])).size).toBe(249);
    expect(COUNTRIES.every((c) => /^[A-Z]{3}$/.test(c[0]) && /^[A-Z]{2}$/.test(c[1]))).toBe(true);
    expect(defaultCountryIso3("en-GH")).toBe("GHA");
    expect(defaultCountryIso3("en")).toBe("NGA");
    expect(searchCountries("kenya").map((c) => c[0])).toEqual(["KEN"]);
    expect(read("app/api/topups/plans/route.ts")).toMatch(/\/\^\[A-Za-z\]\{3\}\$\//);
  });
  it("🔴 the screen pays with the server's plan price, through the SDK, and the store's code list leaves top-ups out", () => {
    const screen = read("apps/mobile/src/app/topups.tsx");
    expect(screen).toMatch(/buyTopup\(\{ planId: plan\.id, recipient: cleaned, expectedCents: plan\.priceCents, idempotencyKey: key\.current\.key \}\)/);
    expect(screen).toMatch(/Alert\.alert\(c\.title, c\.body/);
    expect(read("apps/mobile/src/app/store.tsx")).toMatch(/filter\(\(x\) => x\.kind !== "topup"\)/);
    expect(read("apps/mobile/src/app/wallet.tsx")).toMatch(/router\.push\("\/topups"\)/);
    expect(read("apps/mobile/src/app/_layout.tsx")).toMatch(/name="topups"/);
  });
});

/* Owner 2026-12-18: top-ups only for Nigerian users, billed in naira converted from the coin rate. */
describe("Nigeria only, in naira", () => {
  it("shows to a phone set to Nigeria, by region or time zone", () => {
    expect(isNigeriaUser("en-NG", "Europe/London")).toBe(true);
    expect(isNigeriaUser("en-US", "Africa/Lagos")).toBe(true);
    expect(isNigeriaUser("en-GH", "Africa/Accra")).toBe(false);
    expect(isNigeriaUser(undefined, undefined)).toBe(false);
  });
  it("the naira price from the server leads; coins only when there's no rate", () => {
    const coins = (c: number) => `${c}c`;
    expect(priceText({ priceCents: 76, priceKobo: 125_400 }, coins)).toBe("₦1,254.00");
    expect(priceText({ priceCents: 76, priceKobo: null }, coins)).toBe("76c");
    expect(priceText({ priceCents: 76 }, coins)).toBe("76c");
  });
  it("🔴 the screen asks only for Nigeria, prices in naira, and the wallet shows it only in Nigeria", () => {
    expect(TOPUP_COUNTRY).toBe("NGA");
    const screen = read("apps/mobile/src/app/topups.tsx");
    expect(screen).toMatch(/topupPlans\(\{ country: TOPUP_COUNTRY \}/);
    expect(screen).not.toMatch(/defaultCountryIso3|searchCountries/);
    expect(screen).toMatch(/const price = priceText\(plan,/);
    expect(read("apps/mobile/src/app/wallet.tsx")).toMatch(/\{NIGERIA \? \(\s*<Pressable accessibilityRole="button" onPress=\{\(\) => router\.push\("\/topups"\)\}>/);
    // the server's price field is the one the app reads
    expect(read("app/api/topups/plans/route.ts")).toMatch(/priceKobo:/);
  });
});
