import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { inTopupCountry, isNigerianMobile, normalizeMobile, parseOperators, parsePlan, priceKobo, recipientFor, serviceOf } from "./dtone-plans";

/**
 * Airtime, data and bills (0358): reading DT One's catalogue. Fixtures are in the shapes of DT One's published API
 * reference (GET /products, POST /lookup/mobile-number). The money functions are proven against real PostgreSQL in
 * supabase/tests/0351_digital_store.pglite.mjs (the 0358 section, with mutants).
 */

const fixed = (over: Record<string, unknown> = {}) => ({
  id: 28524,
  name: "1,000 NGN",
  description: "",
  type: "FIXED_VALUE_RECHARGE",
  service: { id: 1, name: "Mobile", subservice: { id: 11, name: "Airtime" } },
  tags: ["AIRTIME"],
  operator: { id: 1613, name: "MTN Nigeria", country: { iso_code: "NGA", name: "Nigeria" } },
  destination: { amount: 1000, unit: "NGN", unit_type: "CURRENCY" },
  prices: { retail: null, wholesale: { amount: 0.71, fee: 0, unit: "USD", unit_type: "CURRENCY" } },
  validity: null,
  required_credit_party_identifier_fields: [["mobile_number"]],
  required_debit_party_identifier_fields: null,
  required_sender_fields: null,
  required_beneficiary_fields: null,
  required_statement_identifier_fields: null,
  required_additional_identifier_fields: null,
  ...over,
});

describe("which DT One plans we sell", () => {
  it("a fixed airtime plan: exact wholesale in minor units, the recipient is the mobile number", () => {
    expect(parsePlan(fixed())).toMatchObject({ id: "28524", service: "airtime", category: "Airtime", operatorId: "1613", operatorName: "MTN Nigeria", countryIso3: "NGA", faceMinor: 100000, faceCurrency: "NGN", recipient: "mobile_number", wholesaleMinor: 71, wholesaleCurrency: "USD" });
  });
  it("data and bundles are Data; validity is spelled out", () => {
    const p = parsePlan(fixed({ service: { id: 1, subservice: { id: 12, name: "Data" } }, tags: ["DATA"], destination: { amount: 1.5, unit: "GB", unit_type: "DATA" }, validity: { quantity: 30, unit: "DAY" } }));
    expect(p).toMatchObject({ service: "data", faceMinor: null, faceCurrency: null, validity: "30 days" });
    expect(parsePlan(fixed({ service: { id: 1, subservice: { name: "Bundles" } }, tags: ["BUNDLE"] }))?.service).toBe("data");
  });
  it("a Utilities plan (service 3) is a bill, paid to an account number", () => {
    const p = parsePlan(fixed({ service: { id: 3, name: "Utilities", subservice: { name: "Electricity" } }, required_credit_party_identifier_fields: [["account_number"]] }));
    expect(p).toMatchObject({ service: "bill", category: "Electricity", recipient: "account_number" });
  });
  it("🔴 teeth: a ranged plan is not sold (its price is a rate, not exact)", () => {
    expect(parsePlan(fixed({ type: "RANGED_VALUE_RECHARGE" }))).toBeNull();
    expect(parsePlan(fixed({ type: "RANGED_VALUE_PAYMENT", service: { id: 3 } }))).toBeNull();
    expect(parsePlan(fixed({ type: "FIXED_VALUE_PIN_PURCHASE" }))).toBeNull();
  });
  it("🔴 teeth: a plan that needs a field we don't collect is not sold", () => {
    expect(parsePlan(fixed({ required_sender_fields: [["first_name", "last_name"]] }))).toBeNull();
    expect(parsePlan(fixed({ required_statement_identifier_fields: [["reference"]] }))).toBeNull();
    expect(parsePlan(fixed({ required_credit_party_identifier_fields: [["mobile_number", "account_qualifier"]] }))).toBeNull();
  });
  it("any one alternative is enough", () => {
    expect(recipientFor({ required_credit_party_identifier_fields: [["mobile_number", "account_qualifier"], ["account_number"]] }, "mobile_number")).toBe("account_number");
    expect(recipientFor({ required_credit_party_identifier_fields: [[]] }, "account_number")).toBe("account_number");
    expect(recipientFor({ required_debit_party_identifier_fields: [[]] }, "mobile_number")).toBe("mobile_number");
  });
  it("teeth: no wholesale price, a bad id or an unknown service is not sold", () => {
    expect(parsePlan(fixed({ prices: { wholesale: null } }))).toBeNull();
    expect(parsePlan(fixed({ prices: { wholesale: { amount: 0, unit: "USD" } } }))).toBeNull();
    expect(parsePlan(fixed({ id: "12a" }))).toBeNull();
    expect(serviceOf({ service: { id: 4 } })).toBeNull();
    expect(parsePlan(fixed({ service: { id: 13, name: "eSIM" } }))).toBeNull();
  });
});

describe("number lookup", () => {
  it("DT One's best match comes first", () => {
    const ops = parseOperators([
      { id: 1412, name: "ATT Mexico", country: { iso_code: "MEX", name: "Mexico" }, identified: false },
      { id: 1414, name: "Telcel Mexico", country: { iso_code: "MEX", name: "Mexico" }, identified: true },
    ]);
    expect(ops.map((o) => o.id)).toEqual(["1414", "1412"]);
    expect(ops[0]).toMatchObject({ name: "Telcel Mexico", countryIso3: "MEX", identified: true });
    expect(parseOperators({ errors: [] })).toEqual([]);
  });
  it("a typed number becomes E.164, or nothing", () => {
    expect(normalizeMobile("+234 803 123-4567")).toBe("+2348031234567");
    expect(normalizeMobile("00 44 (7700) 900123")).toBe("+447700900123");
    expect(normalizeMobile("08031234567")).toBeNull();
    expect(normalizeMobile("+0123456789")).toBeNull();
  });
});

describe("the routes and the engine agree with these rules", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("🔴 the purchase route re-reads and re-prices the plan, and refuses a price that differs", () => {
    const route = read("app/api/topups/orders/route.ts");
    expect(route).toMatch(/freshPlan\(parsed\.data\.planId\)/);
    expect(route).toMatch(/pricePlan\(plan, state\)/);
    expect(route).toMatch(/priced\.priceCents !== parsed\.data\.expectedCents/);
    // the price sent to the reserve is the SERVER's, never the request's
    expect(route).toMatch(/p_price_cents: priced\.priceCents/);
    expect(route).not.toMatch(/p_price_cents: parsed\.data/);
  });
  it("every top-up route accepts the app's Bearer token", () => {
    for (const r of ["lookup", "plans", "orders"]) expect(read(`app/api/topups/${r}/route.ts`)).toMatch(/getRequestSupabase\(request\)/);
  });
  it("🔴 the engine names the recipient to DT One and settles a top-up without a code", () => {
    const fulfil = read("lib/store/fulfil.ts");
    expect(fulfil).toMatch(/creditParty: creditPartyOf\(o\)/);
    expect(fulfil).toMatch(/if \(!isTopup\(o\)\) \{\s*if \(!out\.code\) return false;/);
    expect(read("lib/store/orders.ts")).toMatch(/o\.kind === "topup"/);
  });
  it("🔴 every key the app sends (TopupBuyInput) is one the purchase route reads, and none is missing", () => {
    const types = read("lib/sdk/types.ts");
    const body = types.match(/export interface TopupBuyInput \{([\s\S]*?)\n\}/)?.[1] ?? "";
    const sent = [...body.matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]).sort();
    const route = read("app/api/topups/orders/route.ts");
    const schema = route.match(/const buySchema = z\s*\.object\(\{([\s\S]*?)\}\)\s*\.strict\(\)/)?.[1] ?? "";
    const read_ = [...schema.matchAll(/^\s{4}(\w+): z\./gm)].map((m) => m[1]).sort();
    expect(sent).toEqual(["expectedCents", "idempotencyKey", "planId", "recipient"]);
    expect(read_).toEqual(sent);
  });
});

/* Owner 2026-12-18: top-ups for Nigerian users only, billed in naira converted from the coin rate. */
describe("Nigeria only, priced in naira", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("only +234 numbers and Nigerian plans", () => {
    expect(isNigerianMobile("+2348031234567")).toBe(true);
    expect(isNigerianMobile("+233201234567")).toBe(false);
    expect(isNigerianMobile("+12345678901")).toBe(false);
    expect(inTopupCountry(parsePlan(fixed())!)).toBe(true);
    expect(inTopupCountry(parsePlan(fixed({ operator: { id: 9, name: "MTN Ghana", country: { iso_code: "GHA" } } }))!)).toBe(false);
    expect(inTopupCountry({ countryIso3: null })).toBe(false);
  });
  it("naira from the coin price, in whole kobo, rounded half up, never a float", () => {
    expect(priceKobo(100, 165_000)).toBe(165_000); // $1.00 at ₦1,650/$ = ₦1,650.00
    expect(priceKobo(71, 165_000)).toBe(117_150);
    expect(priceKobo(1, 150_050)).toBe(1_501); // 1,500.5 kobo → 1,501
    expect(priceKobo(1, 150_049)).toBe(1_500);
    expect(priceKobo(100, null)).toBeNull();
    expect(priceKobo(100, 0)).toBeNull();
    expect(priceKobo(1.5, 165_000)).toBeNull();
  });
  it("🔴 every route enforces it: lookup, plans and the purchase", () => {
    expect(read("app/api/topups/lookup/route.ts")).toMatch(/if \(!isNigerianMobile\(mobile\)\) return/);
    const plans = read("app/api/topups/plans/route.ts");
    expect(plans).toMatch(/country\.toUpperCase\(\) !== TOPUP_COUNTRY\) return/);
    expect(plans).toMatch(/priceKobo: priceKobo\(p\.priceCents, koboPerUsd\)/);
    const orders = read("app/api/topups/orders/route.ts");
    expect(orders).toMatch(/if \(!inTopupCountry\(plan\)\) return/);
    expect(orders).toMatch(/!isNigerianMobile\(recipient\)\) return/);
    const server = read("lib/topups/server.ts");
    expect(server.match(/inTopupCountry\(p\)/g)?.length).toBe(2);
    expect(server).toMatch(/if \(iso3 !== TOPUP_COUNTRY\) return \[\];/);
  });
});
