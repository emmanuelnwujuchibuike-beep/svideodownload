import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { normalizeRewardsConfig, REWARDS_DEFAULTS, SUB_DEFAULTS, versionRewardsConfig } from "@/lib/rewards/config";

import { commissionFor, EXCLUSIVE_AFFILIATE_DEFAULTS, normalizeExclusiveAffiliateConfig, rateLabel } from "./config";

/**
 * The programme's settings, and the 🔴 mirror between the TS normaliser (what the admin saves and members are shown)
 * and xaff_config() in migration 0318 (what the database applies). A drift between the two would show members one
 * rule and pay another.
 */

const SQL = readFileSync(path.join(process.cwd(), "supabase/migrations/0318_exclusive_affiliate_functions.sql"), "utf8");

/** Every `public.xaff_int(v, '<key>', default, min, max)` in xaff_config, as key -> [default, min, max]. */
function sqlIntRules(sql: string): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const m of sql.matchAll(/public\.xaff_int\(v, '([A-Za-z]+)', (\d+), (\d+), (\d+)\)/g)) out[m[1]!] = [Number(m[2]), Number(m[3]), Number(m[4])];
  return out;
}
/** The mismatches between the SQL rules and the TS normaliser (empty = they agree). */
function mirrorErrors(sql: string): string[] {
  const rules = sqlIntRules(sql);
  const errs: string[] = [];
  const intKeys = ["rateBp", "fixedCents", "attributionDays", "holdDays", "minTransactionCents", "payoutMinCents", "burstPerHour"] as const;
  for (const k of intKeys) {
    const r = rules[k];
    if (!r) {
      errs.push(`${k} missing in SQL`);
      continue;
    }
    const [d, min, max] = r;
    if (EXCLUSIVE_AFFILIATE_DEFAULTS[k] !== d) errs.push(`${k} default ${EXCLUSIVE_AFFILIATE_DEFAULTS[k]} vs SQL ${d}`);
    if (normalizeExclusiveAffiliateConfig({ [k]: -1e12 })[k] !== min) errs.push(`${k} min`);
    if (normalizeExclusiveAffiliateConfig({ [k]: 1e12 })[k] !== max) errs.push(`${k} max`);
  }
  if (!/'enabled', case when jsonb_typeof\(v -> 'enabled'\) = 'boolean' then \(v ->> 'enabled'\)::boolean else true end/.test(sql) || EXCLUSIVE_AFFILIATE_DEFAULTS.enabled !== true) errs.push("enabled default");
  if (!/'subsequentPurchases', case when .* else false end/.test(sql) || EXCLUSIVE_AFFILIATE_DEFAULTS.subsequentPurchases !== false) errs.push("subsequentPurchases default");
  if (!/'basis', case when v ->> 'basis' in \('price', 'platform_fee', 'fixed'\) then v ->> 'basis' else 'price' end/.test(sql) || EXCLUSIVE_AFFILIATE_DEFAULTS.basis !== "price") errs.push("basis default");
  return errs;
}

describe("Exclusive affiliate settings — the owner's decisions are the defaults", () => {
  it("D3 price basis at 10%, D4 14 days, D5 30 days, D7 first purchase only, programme on", () => {
    expect(EXCLUSIVE_AFFILIATE_DEFAULTS).toMatchObject({ enabled: true, basis: "price", rateBp: 1000, holdDays: 14, attributionDays: 30, subsequentPurchases: false });
  });

  it("🔴 the TS normaliser mirrors xaff_config() in 0318 (defaults and clamps)", () => {
    expect(mirrorErrors(SQL)).toEqual([]);
  });

  it("teeth: a migration whose default drifted is caught", () => {
    expect(mirrorErrors(SQL.replace("'holdDays', 14,", "'holdDays', 7,"))).not.toEqual([]);
    expect(mirrorErrors(SQL.replace("else false end", "else true end"))).not.toEqual([]);
  });

  it("malformed values fall back to the defaults; numbers are clamped and floored", () => {
    expect(normalizeExclusiveAffiliateConfig({ rateBp: "x", basis: "everything", holdDays: null, enabled: "yes" })).toEqual(EXCLUSIVE_AFFILIATE_DEFAULTS);
    expect(normalizeExclusiveAffiliateConfig({ rateBp: 1234.9, attributionDays: 0 })).toMatchObject({ rateBp: 1234, attributionDays: 1 });
  });
});

describe("commission arithmetic (the database's floor, shown to members)", () => {
  it("price basis: 10% of the creator price", () => {
    expect(commissionFor({ priceCents: 1000, buyerFeeCents: 100 }, { basis: "price", rateBp: 1000, fixedCents: 0 })).toBe(100);
    expect(commissionFor({ priceCents: 999, buyerFeeCents: 99 }, { basis: "price", rateBp: 1000, fixedCents: 0 })).toBe(99);
  });
  it("platform-fee basis and fixed basis", () => {
    expect(commissionFor({ priceCents: 2000, buyerFeeCents: 200 }, { basis: "platform_fee", rateBp: 5000, fixedCents: 0 })).toBe(100);
    expect(commissionFor({ priceCents: 2000, buyerFeeCents: 200 }, { basis: "fixed", rateBp: 1000, fixedCents: 75 })).toBe(75);
  });
  it("D3 acknowledged: at today's 10% buyer fee, 10% of price equals the buyer fee", () => {
    for (const price of [100, 500, 1000, 2700, 99_990]) {
      const fee = Math.floor((price * SUB_DEFAULTS.purchaseFeePercent * 100) / 10_000);
      expect(commissionFor({ priceCents: price, buyerFeeCents: fee }, EXCLUSIVE_AFFILIATE_DEFAULTS)).toBe(fee);
    }
  });
  it("labels", () => {
    expect(rateLabel({ basis: "price", rateBp: 1000, fixedCents: 0 })).toBe("10% of the subscription price");
    expect(rateLabel({ basis: "price", rateBp: 1250, fixedCents: 0 })).toBe("12.5% of the subscription price");
    expect(rateLabel({ basis: "fixed", rateBp: 0, fixedCents: 150 })).toBe("$1.50 per subscription");
  });
});

describe("frenzRewards carries the programme beside — never inside — the AI affiliate settings", () => {
  it("defaults and normalisation", () => {
    const c = normalizeRewardsConfig({ exclusiveAffiliate: { rateBp: 2000 }, affiliate: { rateBp: 700 } });
    expect(c.exclusiveAffiliate.rateBp).toBe(2000);
    expect(c.affiliate).toEqual({ enabled: true, rateBp: 700, minFollowers: 5000 });
    // the AI programme's own defaults are untouched by this work
    expect(REWARDS_DEFAULTS.affiliate).toEqual({ enabled: true, rateBp: 1000, minFollowers: 5000 });
  });
  it("a change to the programme bumps the rules version (it is a money setting)", () => {
    const a = normalizeRewardsConfig({});
    const b = normalizeRewardsConfig({ exclusiveAffiliate: { holdDays: 21 } });
    expect(versionRewardsConfig(a, b).version).toBe(a.version + 1);
    expect(versionRewardsConfig(a, normalizeRewardsConfig({})).version).toBe(a.version);
  });
});
