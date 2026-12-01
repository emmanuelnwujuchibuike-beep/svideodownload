import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { AI_WALLET_DEFAULTS, normalizeAiWalletConfig, normalizePaystackCountries, PAYSTACK_COUNTRIES_MAX } from "@/lib/ai/credits/wallet-config";
import { offeredProviders, paystackAllowedIn, routePayment, PAYSTACK_EVERYWHERE } from "@/lib/payments/router";

/*
  Owner, 2026-11-03: "Paystack selection shouldn't show for Global — only supported selected country should Paystack show
  for deposit/sub." The router drops Paystack for a member whose edge country is not in `wallet.paystackCountries`.
*/
const routing = AI_WALLET_DEFAULTS.routing;
const both = () => true;

describe("Paystack only in the admin's Paystack countries", () => {
  it("defaults to Nigeria only", () => {
    expect(AI_WALLET_DEFAULTS.paystackCountries).toEqual(["NG"]);
    expect(normalizeAiWalletConfig({}).paystackCountries).toEqual(["NG"]);
    expect(normalizeAiWalletConfig(null).paystackCountries).toEqual(["NG"]);
  });

  it("a member outside the list is never offered or routed to Paystack — for top-ups, verification and ads", () => {
    for (const purpose of ["wallet_topup", "verification", "ad_campaign"] as const) {
      expect(routePayment({ purpose, market: "other", routing, usable: both, country: "GB", paystackCountries: ["NG"] }), purpose).toEqual(["flutterwave"]);
      expect(offeredProviders({ purpose, market: "other", routing, usable: both, memberChoice: true, country: "US", paystackCountries: ["NG"] }), purpose).toEqual(["flutterwave"]);
    }
  });

  it("🔴 owner 12-01: SUBSCRIPTIONS reach Paystack in every country (card, Apple Pay, Google Pay…), whatever the list says", () => {
    for (const purpose of ["site_subscription", "ai_subscription", "sub_purchase"] as const) {
      expect(routePayment({ purpose, market: "other", routing, usable: both, country: "GB", paystackCountries: ["NG"] }), purpose).toContain("paystack");
      expect(routePayment({ purpose, market: "other", routing, usable: both, country: "", paystackCountries: ["NG"] }), purpose).toContain("paystack");
    }
    // the list still governs everything else (teeth: the exemption is exactly these three)
    expect([...PAYSTACK_EVERYWHERE].sort()).toEqual(["ai_subscription", "site_subscription", "sub_purchase"]);
  });

  it("the member's own pick can't bring Paystack back", () => {
    expect(routePayment({ purpose: "wallet_topup", market: "other", routing, usable: both, country: "GH", paystackCountries: ["NG"], preferred: "paystack" })).toEqual(["flutterwave"]);
  });

  it("with Flutterwave down, a member outside the list has no card rail for a top-up (never a silent Paystack) — a subscription still has Paystack", () => {
    expect(routePayment({ purpose: "wallet_topup", market: "other", routing, usable: (p) => p === "paystack", country: "KE", paystackCountries: ["NG"] })).toEqual([]);
    expect(routePayment({ purpose: "sub_purchase", market: "other", routing, usable: (p) => p === "paystack", country: "KE", paystackCountries: ["NG"] })).toEqual(["paystack"]);
  });

  it("a member inside the list keeps the route table exactly as before", () => {
    expect(routePayment({ purpose: "wallet_topup", market: "NG", routing, usable: both, country: "NG", paystackCountries: ["NG"] })).toEqual(["paystack", "flutterwave"]);
    expect(routePayment({ purpose: "wallet_topup", market: "other", routing, usable: both, country: "GH", paystackCountries: ["NG", "GH"] })).toEqual(["flutterwave", "paystack"]);
  });

  it("an unknown country (the edge sent none) is outside every list", () => {
    expect(paystackAllowedIn("", ["NG"])).toBe(false);
    expect(paystackAllowedIn("NG", [])).toBe(false);
    expect(paystackAllowedIn("NG", ["NG"])).toBe(true);
  });

  it("the saved list is cleaned: codes upper-cased, junk and repeats dropped, capped; an empty saved list stays empty", () => {
    expect(normalizePaystackCountries(["ng", " gh ", "NG", "Nigeria", 7, null, "z"])).toEqual(["NG", "GH"]);
    expect(normalizePaystackCountries([])).toEqual([]);
    expect(normalizePaystackCountries("NG")).toEqual(["NG"]);
    const many = Array.from({ length: 200 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26) % 26, 65 + (i % 26)));
    expect(normalizePaystackCountries(many)).toHaveLength(PAYSTACK_COUNTRIES_MAX);
  });
});

/* ── every checkout passes the country: a source scan with teeth ─────────────────────────────────────────────── */

const ROOTS = ["app", "lib", "features"];
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
  });
}

/** Each `routePayment({…})` / `offeredProviders({…})` call's argument text that does not name a `country`. */
function callsWithoutCountry(src: string): string[] {
  const out: string[] = [];
  const re = /\b(routePayment|offeredProviders)\(\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length - 1;
    for (; i < src.length; i++) {
      if (src[i] === "{") depth++;
      else if (src[i] === "}" && --depth === 0) break;
    }
    const arg = src.slice(m.index, i + 1);
    if (!/\bcountry\b/.test(arg) || !/\bpaystackCountries\b/.test(arg)) out.push(arg.slice(0, 80));
  }
  return out;
}

describe("every checkout hands the router the member's country", () => {
  it("no production call to routePayment / offeredProviders leaves the country out", () => {
    const offenders = ROOTS.flatMap(files)
      .filter((f) => !f.endsWith("lib/payments/router.ts"))
      .flatMap((f) => callsWithoutCountry(readFileSync(f, "utf8")).map((c) => `${f}: ${c}`));
    expect(offenders).toEqual([]);
  });

  it("teeth: a call without the country is caught", () => {
    expect(callsWithoutCountry("routePayment({ purpose: 'x', market, routing, usable, preferred })")).toHaveLength(1);
    expect(callsWithoutCountry("offeredProviders({ purpose: 'x', market, routing: { a: { b: 1 } }, usable, memberChoice })")).toHaveLength(1);
    expect(callsWithoutCountry("routePayment({ purpose: 'x', market, routing, usable, country, paystackCountries: list })")).toHaveLength(0);
  });
});
