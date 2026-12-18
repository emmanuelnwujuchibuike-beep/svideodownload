import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { COUNTRIES } from "./countries";
import { accountOk, billersOf, confirmText, defaultCountryIso3, normalizeMobile, plansFor, searchCountries, TOPUP_STAGE, TOPUP_TABS } from "./topup-spec";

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
