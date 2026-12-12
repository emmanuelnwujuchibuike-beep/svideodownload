import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { normalizeAiWalletConfig, TOPUP_PROVIDER_IDS } from "@/lib/ai/credits/wallet-config";
import { routePayment } from "@/lib/payments/router";

import { isRemovedProviderReference } from "./removed-providers";

/** These tests are about the route table: the member is in a Paystack country (the country rule has its own tests in lib/payments/paystack-countries.test.ts). */
const PAYSTACK_HERE = { country: "NG", paystackCountries: ["NG"] };

/**
 * Bachs (bachs.io) was REMOVED on 2026-10-17 (owner) and came BACK on 2026-12-11 (owner: "replace kora with bachs")
 * as ONE thing only: the hosted checkout for members in Africa (lib/bachs, the webhook, the payment-sheet quote). The
 * 2026-10 integration (its routing provider, plan subscriptions, admin product check) stays gone, its references stay
 * history, and no other file may reach Bachs's keys or API around lib/bachs.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
function sources(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (n === "node_modules" || n.startsWith(".")) continue;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n)) out.push(p);
  }
  return out;
}

/** The only files that may talk to Bachs directly (keys, host): the rail itself and its webhook. */
const BACHS_HOME = ["lib/bachs/client.ts", "lib/bachs/config.ts", "lib/bachs/charge.ts", "app/api/bachs/webhook/route.ts"];

describe("Bachs is the Africa rail, and only that (2026-12-11)", () => {
  it("the 2026-10 Bachs integration stays gone: its admin product check, its plan cancel, its modules", () => {
    for (const r of ["app/api/admin/ai/plans/verify-bachs/route.ts", "app/api/ai/subscriptions/cancel/route.ts"]) expect(existsSync(join(ROOT, r)), r).toBe(false);
    for (const m of ["lib/payments/bachs.ts", "lib/ai/wallet/bachs-topup.ts", "lib/ai/credits/bachs-plans.ts"]) expect(existsSync(join(ROOT, m)), m).toBe(false);
    for (const m of BACHS_HOME) expect(existsSync(join(ROOT, m)), m).toBe(true);
  });

  /** what would mean a file reaches Bachs around lib/bachs (its keys, its host, the removed modules) */
  const bypass = (src: string) => /@\/lib\/payments\/bachs\b|bachs-topup|bachs-plans|BACHS_(SECRET_KEY|WEBHOOK_SECRET|API_BASE)|api\.bachs\.io/.test(src);

  it("no file outside lib/bachs and its webhook reads Bachs's keys or calls its API", () => {
    const offenders = ["app", "lib", "features", "components"]
      .flatMap((d) => sources(join(ROOT, d)))
      .map((f) => f.slice(ROOT.length + 1).replace(/\\/g, "/"))
      .filter((f) => !BACHS_HOME.includes(f) && bypass(read(f)));
    expect(offenders).toEqual([]);
    // reads every source file: ~5 s on a busy machine, so the default 5 s timeout made it flaky (2026-10-19)
  }, 30_000);

  it("teeth: each way around lib/bachs is caught", () => {
    expect(bypass(`import { createBachsCheckout } from "@/lib/payments/bachs";`)).toBe(true);
    expect(bypass(`const k = process.env.BACHS_SECRET_KEY;`)).toBe(true);
    expect(bypass(`fetch("https://api.bachs.io/v1/checkout-sessions")`)).toBe(true);
    expect(bypass(`import { createBachsCheckout } from "@/lib/bachs/client";`)).toBe(false);
  });

  it("the env template names the Bachs keys the rail needs", () => {
    expect(read(".env.example")).toMatch(/BACHS_SECRET_KEY=/);
    expect(read(".env.example")).toMatch(/BACHS_WEBHOOK_SECRET=/);
  });
});

describe("a saved setting can't bring Bachs back", () => {
  it("the live providers are Flutterwave and Paystack (Part 2) — never Bachs; a stored 'bachs' route or legacy switch reads as the default route", () => {
    expect(TOPUP_PROVIDER_IDS).toEqual(["flutterwave", "paystack"]);
    expect(TOPUP_PROVIDER_IDS as readonly string[]).not.toContain("bachs");
    const w = normalizeAiWalletConfig({ provider: "bachs", routing: { NG: { wallet_topup: { primary: "bachs", fallback: "paystack" }, ai_subscription: { primary: "bachs", fallback: null }, ad_campaign: { primary: "bachs", fallback: "bachs" } } } });
    expect(w.provider).toBe("paystack");
    expect(JSON.stringify(w.routing)).not.toContain("bachs");
    for (const purpose of ["wallet_topup", "ai_subscription", "ad_campaign", "sub_purchase", "verification"] as const) {
      const all = routePayment({ ...PAYSTACK_HERE,  purpose, market: "NG", routing: w.routing, usable: () => true, preferred: "bachs" });
      expect(all).toEqual(["paystack", "flutterwave"]); // Nigeria: Paystack first (owner, 2026-10-27)
      expect(all as string[]).not.toContain("bachs");
      // with Flutterwave unconfirmed, Paystack still takes the payment
      expect(routePayment({ ...PAYSTACK_HERE,  purpose, market: "NG", routing: w.routing, usable: (p) => p === "paystack", preferred: "bachs" })).toEqual(["paystack"]);
    }
  });
});

describe("historical Bachs references are held, never sent down the Paystack path", () => {
  it("recognises every reference Bachs minted, and nothing else", () => {
    for (const r of ["frenz_bachs_topup_1", "frenz_bachs_plan_1", "frenz_bachs_ad_1"]) expect(isRemovedProviderReference(r), r).toBe(true);
    for (const r of ["frenz_ai_topup_1", "frenz_ad_1", "frenz_sub_1", "bachs"]) expect(isRemovedProviderReference(r), r).toBe(false);
  });

  it("both verify-on-return routes stop at it BEFORE any Paystack call, answering pending", () => {
    const topup = read("app/api/ai/balance/topup/verify/route.ts");
    const guard = topup.indexOf("if (isRemovedProviderReference(reference)) return NextResponse.json({ credited: false, pending: true });");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(topup.indexOf("verifyTransaction(reference)"));
    const plan = read("app/api/ai/subscriptions/verify/route.ts");
    const pg = plan.indexOf('if (isRemovedProviderReference(reference)) return NextResponse.json({ activated: false, status: "pending" });');
    expect(pg).toBeGreaterThan(-1);
    expect(pg).toBeLessThan(plan.indexOf("verifyTransaction(reference)"));
  });

  /**
   * Part 2 (0271) widens these checks for Flutterwave. What must never happen is a check that drops
   * 'bachs': the historical rows would become invalid. Every (re)definition of the three provider
   * checks in a migration from 0259 on must still allow 'bachs'.
   */
  const HISTORY_CHECKS = /add constraint (ai_topup_attempts_provider_chk|payment_provider_events_provider_chk|ad_campaigns_method_chk)\s+check\s*\(([^;]*)\)/gi;
  const narrowsHistory = (sql: string) => [...sql.matchAll(HISTORY_CHECKS)].filter((m) => !/'bachs'/.test(m[2]!)).map((m) => m[1]!);

  it("the schema keeps 'bachs' valid for history: a migration may widen the provider checks, never drop 'bachs'", () => {
    // migration FILES only: a folder (or any non-.sql file) dropped into supabase/migrations is not a migration
    // (2026-11-03: a `tests` folder there sorted after "0259" and was read as one — EISDIR)
    const migrations = readdirSync(join(ROOT, "supabase", "migrations"), { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith(".sql") && d.name >= "0259")
      .map((d) => d.name);
    expect(migrations.length).toBeGreaterThan(50);
    for (const m of migrations) expect(narrowsHistory(read(`supabase/migrations/${m}`)), m).toEqual([]);
    // 0271 really widens all three (the guard above is not vacuous)
    const m271 = read("supabase/migrations/0271_payment_provider_flutterwave.sql");
    expect([...m271.matchAll(HISTORY_CHECKS)].map((x) => x[1])).toEqual(["ai_topup_attempts_provider_chk", "payment_provider_events_provider_chk", "ad_campaigns_method_chk"]);
    for (const x of m271.matchAll(HISTORY_CHECKS)) expect(x[2]).toMatch(/'flutterwave'/);
  });

  it("teeth: a check that drops 'bachs' is caught; one that keeps it is not", () => {
    expect(narrowsHistory("alter table public.ai_topup_attempts add constraint ai_topup_attempts_provider_chk check (provider in ('paystack', 'flutterwave'));")).toEqual(["ai_topup_attempts_provider_chk"]);
    expect(narrowsHistory("alter table public.ad_campaigns add constraint ad_campaigns_method_chk check (payment_method is null or payment_method in ('credits', 'paystack'));")).toEqual(["ad_campaigns_method_chk"]);
    expect(narrowsHistory("alter table public.ai_topup_attempts add constraint ai_topup_attempts_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs')) not valid;")).toEqual([]);
  });
});
