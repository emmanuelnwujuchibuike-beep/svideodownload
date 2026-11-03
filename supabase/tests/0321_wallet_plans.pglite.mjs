// 0321 (owner, 2026-11-03: subscribe from the wallet, renew from it) — AI plans and Pro / Business paid with Frenz Coin,
// against the REAL functions in PGlite. Run like the other coin harnesses (a folder with @electric-sql/pglite, next to
// credit_wallet.shared.mjs):
//   node 0321_wallet_plans.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the coin wallet (0278–0281, 0284), the plan tables (0004, 0167, 0273, 0274 — their plan statements), 0320, then
// 0321 TWICE. Pinned: a wallet plan takes AVAILABLE coins, exactly the price, writes the plan row (provider wallet, one
// period, ends at its end) and for Pro / Business the member's role; never beside a card plan that keeps charging, never a
// lower or equal plan while one runs; renewing the same wallet plan only inside the window, extending from its end; an
// upgrade starts now; not enough coins moves nothing; the expiry sweep closes ended wallet plans and gives the role back,
// and leaves a card plan alone; service role only.
//
// --mutant=<name> breaks one thing and the run must FAIL:
//   no-0321        the migration is not applied                 -> no wallet plan
//   beside-card    the card-plan check is gone                  -> a wallet plan beside a card plan that keeps charging
//   early-renew    the renewal window is ignored                -> a double tap buys two periods
//   keep-role      the expiry no longer resets the role         -> an ended Pro keeps Pro features
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { coinMigration, depositMigration, depositPrerequisites, migration, split, STUB, U, walletStatements } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const db = new PGlite();
const run = async (stmts) => { for (const s of stmts) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const rpc = async (sql, params = []) => Object.values((await one(sql, params)) ?? {})[0];
const read = (f) => readFileSync(`${dir}/${f}`, "utf8");
const stmt = (file, startsWith) => { const s = split(read(file)).find((x) => x.trim().startsWith(startsWith)); if (!s) throw new Error(`${file}: no statement ${startsWith}`); return s; };
const only = (file, keep) => split(read(file)).filter((x) => keep.some((k) => k.test(x.trim())));
const fnDef = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutateFn = async (name, from, to) => { const d = await fnDef(name); const m = d.split(from).join(to); if (m === d) throw new Error(`mutant did not apply to ${name}`); await db.exec(m); };

await run(split(STUB));
await run(["alter table public.profiles add column role text not null default 'user'"]);
await run(walletStatements(dir));
await run(depositPrerequisites(dir));
await run([
  "create table public.share_links (token text primary key)",
  stmt("0187_rewards_referrals.sql", "create table if not exists public.referral_attributions"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_accounts"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_commissions"),
  stmt("0255_rewards_v2.sql", "create or replace function public.queue_affiliate_commission("),
  "create or replace function public.process_reward_event(p_event text, p_actor uuid, p_source_type text, p_source_id text, p_metadata jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$ begin return '[]'::jsonb; end $$",
  "create unique index creator_memberships_pair_uidx on public.creator_memberships (creator_id, member_id)",
]);
// the plan tables, as production has them
await run(only("0004_monetization.sql", [/^do \$\$ begin\s+create type public\.(billing_plan|subscription_status)/, /^create table if not exists public\.subscriptions/, /^alter table public\.subscriptions add column/]));
await run(only("0167_ai_subscriptions_and_credits.sql", [/^create table if not exists public\.ai_subscriptions/]));
await run(only("0273_site_plan_attempts.sql", [/^alter table public\.subscriptions add column/]));
await run(only("0274_flutterwave_plan_billing.sql", [/^alter table public\.(ai_subscriptions|subscriptions) add column/]));
await run(only("0247_sub_settlement_hardening.sql", [/^alter table public\.sub_purchases/, /^do \$\$ begin\s+-- 0227's money check/, /^create or replace function public\.(settle|reverse)_sub_purchase\(/]));
await run(only("0277_sub_bundles_promotions.sql", [/^create table if not exists public\.sub_promotions/, /^alter table public\.sub_purchases/, /^create or replace function public\.begin_sub_purchase\(/]));
await run(migration(dir));
await run(coinMigration(dir));
await run(depositMigration(dir));
await run(split(read("0281_frenz_coin_restriction_scope.sql")));
await run(split(read("0284_frenz_coin_deposit_hold.sql")));
await run(split(read("0320_wallet_subscriptions.sql")));
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 20) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);
ok(!!(await one("select 1 x from information_schema.tables where table_name = 'ai_subscriptions'")), "(the AI plan table is built from 0167)");

const m = split(read("0321_wallet_plans.sql"));
if (MUTANT !== "no-0321") {
  await run(m);
  await run(m);
}
if (MUTANT === "beside-card") await mutateFn("buy_plan_with_coins", "return jsonb_build_object('ok', false, 'reason', 'card_subscription_active');", "null;");
if (MUTANT === "early-renew") await mutateFn("buy_plan_with_coins", "if v_cur.current_period_end > now() + make_interval(days => greatest(0, coalesce(p_renew_window_days, 3))) then", "if false then");
if (MUTANT === "keep-role") await mutateFn("expire_wallet_plans", "update public.profiles set role = 'user' where id = v_row.user_id and role = 'pro';", "null;");

const fund = async (u, cents) => {
  await db.exec(`select public.ensure_coin_wallet('${u}')`);
  await db.exec("select set_config('frenz.coin_writer', 'on', false)");
  await db.exec(`update ai_product_balances set balance_cents = balance_cents + ${cents} where user_id = '${u}' and product = 'frenz_coin'`);
  await db.exec("select set_config('frenz.coin_writer', 'off', false)");
};
const coin = async (u) => (await one("select balance_cents::int b from ai_product_balances where user_id = $1 and product = 'frenz_coin'", [u]))?.b ?? 0;
const buy = (u, target, plan, cents, over = {}) => rpc("select buy_plan_with_coins($1, $2, $3, $4, $5, $6, $7, $8)", [u, target, plan, cents, over.interval ?? "monthly", over.source ?? "member", "label", 3]).catch((e) => ({ error: e.message }));
const site = (u) => one("select plan::text plan, status::text status, provider, current_period_end, cancel_at_period_end from subscriptions where user_id = $1", [u]);
const ai = (u) => one("select plan, status, provider, current_period_end, cancel_at_period_end from ai_subscriptions where user_id = $1", [u]);
const role = async (u) => (await one("select role from profiles where id = $1", [u]))?.role;
const A = U(1), B = U(2), C = U(3), D = U(4), E = U(5);

// ── an AI plan ──
await fund(A, 5000);
const a1 = await buy(A, "ai_plan", "ai_pro", 1000);
ok(a1?.ok === true && (await coin(A)) === 4000, "AI Pro from the wallet: exactly $10.00 taken");
const ar = await ai(A);
ok(ar?.plan === "ai_pro" && ar.status === "active" && ar.provider === "wallet" && ar.cancel_at_period_end === true && Date.parse(ar.current_period_end) > Date.now() + 27 * 86400e3, "the plan row: active, wallet, one period, ends at its end");
ok(!!(await one("select 1 x from ai_product_ledger where user_id = $1 and kind = 'purchase' and delta_cents = -1000", [A])), "one 'purchase' ledger row");
ok((await buy(A, "ai_plan", "ai_pro", 1000))?.reason === "already_on_plan" && (await coin(A)) === 4000, "a second tap while it runs buys nothing");
// renewal inside the window extends from the end
await db.exec(`update ai_subscriptions set current_period_end = now() + interval '1 day' where user_id = '${A}'`);
const endBefore = Date.parse((await ai(A)).current_period_end);
const rn = await buy(A, "ai_plan", "ai_pro", 1000, { source: "auto" });
ok(rn?.ok === true && rn.renewal === true, "a renewal inside the window is accepted");
const endAfter = Date.parse((await ai(A)).current_period_end);
ok(endAfter - endBefore > 27 * 86400e3 && endAfter - endBefore < 32 * 86400e3, "and extends from the current end by a month");
// upgrade starts now
const up = await buy(A, "ai_plan", "ai_max", 2000);
ok(up?.ok === true && (await ai(A))?.plan === "ai_max", "an upgrade to AI Max starts now");
ok((await buy(A, "ai_plan", "ai_pro", 1000))?.reason === "already_on_plan", "never a lower plan while a higher one runs");

// ── a site plan ──
await fund(B, 3000);
const s1 = await buy(B, "site_plan", "pro", 499);
ok(s1?.ok === true && (await coin(B)) === 2501, "Pro from the wallet: $4.99 taken");
const sr = await site(B);
ok(sr?.plan === "pro" && sr.status === "active" && sr.provider === "wallet" && sr.cancel_at_period_end === true, "the site plan row: active, wallet, ends at its end");
ok((await role(B)) === "pro", "the member's role is Pro");

// ── refusals that move nothing ──
await fund(C, 100);
ok((await buy(C, "site_plan", "pro", 499))?.reason === "insufficient" && (await coin(C)) === 100 && !(await site(C)), "not enough coins: refused, nothing written");
await fund(D, 5000);
await db.exec(`insert into subscriptions (user_id, plan, status, provider, current_period_end, cancel_at_period_end) values ('${D}', 'pro', 'active', 'paystack', now() + interval '20 days', false)`);
ok((await buy(D, "site_plan", "business", 999))?.reason === "card_subscription_active" && (await coin(D)) === 5000, "never beside a card plan that keeps charging");
await fund(E, 5000);
await db.exec(`update profiles set is_suspended = true where id = '${E}'`);
ok((await buy(E, "ai_plan", "ai_pro", 1000))?.reason === "suspended" && (await coin(E)) === 5000, "a suspended member can't buy");
ok((await buy(B, "site_plan", "gold", 499))?.reason === "invalid", "an unknown plan is refused");
ok((await buy(B, "ai_plan", "pro", 499))?.reason === "invalid", "a site plan id on the AI target is refused");

// ── expiry ──
await db.exec(`update subscriptions set current_period_end = now() - interval '1 minute' where user_id = '${B}'`);
await db.exec(`update ai_subscriptions set current_period_end = now() - interval '1 minute' where user_id = '${A}'`);
await db.exec(`update subscriptions set current_period_end = now() - interval '1 minute' where user_id = '${D}'`);
const n = await rpc("select expire_wallet_plans(100)");
ok(Number(n) === 2, "the sweep closes the two ended wallet plans");
ok((await site(B))?.status === "canceled" && (await role(B)) === "user", "an ended Pro is closed and the role goes back to user");
ok((await ai(A))?.status === "canceled", "an ended AI plan is closed");
ok((await site(D))?.status === "active", "a card plan is never touched by the wallet sweep");
// after it ended, buying again starts now
const again = await buy(B, "site_plan", "pro", 499);
ok(again?.ok === true && again.renewal === false && (await role(B)) === "pro", "after it ended, a new period starts now and Pro is back");

// ── service role only ──
const g = await one(`select has_function_privilege('authenticated', 'public.buy_plan_with_coins(uuid, text, text, bigint, text, text, text, integer)', 'execute') a, has_function_privilege('anon', 'public.expire_wallet_plans(integer)', 'execute') b`);
ok(g && !g.a && !g.b, "neither function is reachable by a member or a visitor");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
