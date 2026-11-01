import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Owner, 2026-11-01: "Preserve the existing AI affiliate programme entirely." The Exclusive programme has its own tables,
 * functions, routes and UI; this guard fails if any of them starts reading or writing the AI programme (its tables,
 * its grant function, its status gate, its admin module, its share links or the AI wallet).
 * The database side is proven again in supabase/tests/0318_exclusive_affiliate.pglite.mjs (AI rows unchanged).
 */

const ROOT = process.cwd();
const AI_NAMES = /\b(affiliate_accounts|affiliate_commissions|referral_attributions|grant_affiliate_commission|share_links|ai_product_balances|ai_product_ledger|frenz_ref)\b|@\/lib\/rewards\/affiliate-|@\/lib\/referrals\//;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir)) {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx|sql)$/.test(n) && !/\.test\.tsx?$/.test(n)) out.push(p);
  }
  return out;
}
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|--|\*).*$/gm, "");

const SOURCES = [
  ...files(path.join(ROOT, "lib/exclusive-affiliate")),
  ...files(path.join(ROOT, "features/exclusive-affiliate")),
  ...files(path.join(ROOT, "app/api/exclusive-affiliate")),
  ...files(path.join(ROOT, "app/api/admin/exclusive-affiliates")),
  ...files(path.join(ROOT, "app/x")),
  path.join(ROOT, "features/admin/exclusive-affiliates-admin.tsx"),
  path.join(ROOT, "supabase/migrations/0317_exclusive_affiliates.sql"),
  path.join(ROOT, "supabase/migrations/0318_exclusive_affiliate_functions.sql"),
];

const offenders = (sources: { file: string; text: string }[]) => sources.filter((s) => AI_NAMES.test(stripComments(s.text))).map((s) => path.relative(ROOT, s.file));

describe("🔴 the Exclusive affiliate programme never touches the AI affiliate programme", () => {
  it("no Exclusive affiliate source names an AI affiliate table, function, module or the AI wallet", () => {
    expect(SOURCES.length).toBeGreaterThan(10);
    expect(offenders(SOURCES.map((file) => ({ file, text: readFileSync(file, "utf8") })))).toEqual([]);
  });

  it("teeth: a source that reads affiliate_accounts or imports the AI status gate is caught", () => {
    expect(offenders([{ file: "x.ts", text: `await db.from("affiliate_accounts").select("*")` }])).toEqual(["x.ts"]);
    expect(offenders([{ file: "y.ts", text: `import { isApprovedAffiliate } from "@/lib/rewards/affiliate-status";` }])).toEqual(["y.ts"]);
    expect(offenders([{ file: "z.sql", text: "select public.grant_affiliate_commission(1)" }])).toEqual(["z.sql"]);
    // the Exclusive tables' own names don't trip it
    expect(offenders([{ file: "ok.sql", text: "insert into public.exclusive_affiliate_commissions values (1)" }])).toEqual([]);
  });
});
