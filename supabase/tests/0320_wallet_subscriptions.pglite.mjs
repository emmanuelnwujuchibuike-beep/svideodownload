// 0320 (owner, 2026-11-03: "they fund Wallet and subscribe from wallet … also works for exclusive sub") — paying an
// Exclusive subscription with Frenz Coins, against the REAL functions in PGlite. Run like the other coin harnesses (from a
// folder where @electric-sql/pglite is installed, next to credit_wallet.shared.mjs):
//   node 0320_wallet_subscriptions.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the coin wallet (0278–0281, 0284) and the SUB purchase path (0247, 0276, 0277), then applies 0320 TWICE. Pinned:
// a coin payment debits AVAILABLE coins only (never pending), exactly price + fee, writes a 'purchase' ledger row, and
// settles through settle_sub_purchase (access granted for the period, the creator's earning) in ONE transaction; not
// enough coins, a suspended member, a removed subscriber or a member paid up beyond the renewal window moves nothing;
// a renewal inside the window extends from the current end; a refused settle rolls the coin debit back; the function
// and the table are service-role only.
//
// --mutant=<name> breaks one thing and the run must FAIL:
//   no-0320         the migration is not applied                       -> no coin payment
//   spend-pending   pending (on-hold) coins count as available         -> a deposit still on hold buys a subscription
//   no-window       the "paid up beyond the renewal window" check gone -> a double tap buys two periods
//   keep-on-fail    a refused settle no longer rolls the debit back     -> coins taken, no access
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
const fnDef = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutateFn = async (name, from, to) => { const d = await fnDef(name); const m = d.split(from).join(to); if (m === d) throw new Error(`mutant did not apply to ${name}`); await db.exec(m); };

await run(split(STUB));
await run(walletStatements(dir));
await run(depositPrerequisites(dir));
await run([
  "create table public.share_links (token text primary key)",
  stmt("0187_rewards_referrals.sql", "create table if not exists public.referral_attributions"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_accounts"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_commissions"),
  stmt("0255_rewards_v2.sql", "create or replace function public.queue_affiliate_commission("),
  "create or replace function public.process_reward_event(p_event text, p_actor uuid, p_source_type text, p_source_id text, p_metadata jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$ begin return '[]'::jsonb; end $$",
  // the SUB pieces 0247 / 0277 need (production has them from 0226 / 0227)
  "create unique index creator_memberships_pair_uidx on public.creator_memberships (creator_id, member_id)",
]);
// the SUB purchase path, in production order, BEFORE 0278 (which hardens these tables' foreign keys)
// only their sub_purchases statements and functions (the posts / reports / settings parts aren't built here)
const only = (file, keep) => split(read(file)).filter((x) => keep.some((k) => k.test(x.trim())));
await run(only("0247_sub_settlement_hardening.sql", [/^alter table public\.sub_purchases/, /^create index if not exists sub_purchases_/, /^do \$\$ begin -- 0227's money check/, /^create or replace function public\.(settle|reverse)_sub_purchase\(/]));
await run(only("0277_sub_bundles_promotions.sql", [/^create table if not exists public\.sub_promotions/, /^create index if not exists sub_promotions_/, /^alter table public\.sub_purchases/, /^create index if not exists sub_purchases_/, /^create or replace function public\.begin_sub_purchase\(/]));
await run(migration(dir));
await run(coinMigration(dir));
await run(depositMigration(dir));
await run(split(read("0281_frenz_coin_restriction_scope.sql")));
await run(split(read("0284_frenz_coin_deposit_hold.sql")));
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 20) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);

const m = split(read("0320_wallet_subscriptions.sql"));
if (MUTANT !== "no-0320") {
  await run(m);
  await run(m); // twice: idempotent
}
if (MUTANT === "spend-pending") await mutateFn("pay_sub_with_coins", "v_avail := v_bal.balance_cents - v_bal.pending_cents;", "v_avail := v_bal.balance_cents;");
if (MUTANT === "no-window") await mutateFn("pay_sub_with_coins", "and v_m.period_end > now() + make_interval(days => greatest(0, coalesce(p_renew_window_days, 3)))", "and false");
if (MUTANT === "keep-on-fail") await mutateFn("pay_sub_with_coins", "raise exception 'coin subscription % could not settle: %', p_reference, coalesce(v_settled ->> 'reason', 'unknown');", "return jsonb_build_object('ok', false, 'reason', 'settle_failed');");

// coins: a funded, released balance (adjust_coin_balance is the audited admin door, 0279), and a deposit still on hold
const fund = async (u, cents) => {
  await db.exec(`select public.ensure_coin_wallet('${u}')`);
  await db.exec("select set_config('frenz.coin_writer', 'on', false)");
  await db.exec(`update ai_product_balances set balance_cents = balance_cents + ${cents} where user_id = '${u}' and product = 'frenz_coin'`);
  await db.exec("select set_config('frenz.coin_writer', 'off', false)");
};
const hold = async (u, cents) => {
  await db.exec("select set_config('frenz.coin_writer', 'on', false)");
  await db.exec(`update ai_product_balances set balance_cents = balance_cents + ${cents}, pending_cents = pending_cents + ${cents} where user_id = '${u}' and product = 'frenz_coin'`);
  await db.exec("select set_config('frenz.coin_writer', 'off', false)");
};
const coin = async (u) => (await one("select balance_cents::int b, pending_cents::int p from ai_product_balances where user_id = $1 and product = 'frenz_coin'", [u])) ?? { b: 0, p: 0 };
let seq = 0;
const ref = () => `frenz_sub_fc_00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
// $10.00 a month + a 10% fee = $11.00, 30 days, no hold
const pay = (sub, creator, over = {}) =>
  rpc("select pay_sub_with_coins($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::smallint, $11, $12, $13)", [sub, creator, over.reference ?? ref(), over.price ?? 1000, over.fee ?? 100, over.total ?? 1100, 1000, over.days ?? 30, 0, over.months ?? 1, null, over.source ?? "member", 3]).catch((e) => ({ error: e.message }));
const membership = (sub, creator) => one("select status, billing, period_end, period_index from creator_memberships where member_id = $1 and creator_id = $2", [sub, creator]);
const CREATOR = U(10), A = U(1), B = U(2), C = U(3), D = U(4);

// ── a first payment ──
await fund(A, 5000);
const r1 = ref();
const p1 = await pay(A, CREATOR, { reference: r1 });
ok(p1?.ok === true, "a member with enough coins subscribes from the wallet");
ok((await coin(A)).b === 3900, "exactly price + fee is taken: $50.00 → $39.00");
const led = await one("select kind, status, delta_cents::int d, reference, metadata from ai_product_ledger where user_id = $1 and product = 'frenz_coin' and kind = 'purchase'", [A]);
ok(led?.kind === "purchase" && led.status === "settled" && led.d === -1100 && led.reference === `coin-purchase:${r1}`, "one 'purchase' ledger row of -$11.00");
const pu = await one("select status, provider, charged_currency, charged_minor::int cm, price_cents, fee_cents, provider_ref from sub_purchases where reference = $1", [r1]);
ok(pu?.status === "paid" && pu.provider === "wallet" && pu.charged_currency === "USD" && pu.cm === 1100, "the purchase is recorded as paid by the wallet, $11.00 in USD");
ok(String(pu?.provider_ref ?? "").startsWith("coin-ledger:"), "it points at the coin ledger row that paid it");
const m1 = await membership(A, CREATOR);
ok(m1?.status === "active" && m1.billing === "sub" && Date.parse(m1.period_end) > Date.now() + 29 * 86400e3, "access is granted for the period");
const earn = await one("select lifetime_cents::int l from sub_balances where creator_id = $1", [CREATOR]);
ok(earn?.l === 1000, "the creator earns the price (the fee is Frenz's), exactly as a card payment");

// ── refusals that move nothing ──
const again = await pay(A, CREATOR);
ok(again?.reason === "already_active" && (await coin(A)).b === 3900, "paid up beyond the renewal window: a second tap buys nothing");
await fund(B, 500);
ok((await pay(B, CREATOR))?.reason === "insufficient" && (await coin(B)).b === 500, "not enough coins: refused, nothing taken");
ok(!(await one("select 1 x from sub_purchases where subscriber_id = $1", [B])), "and no purchase row is left behind");
await fund(C, 200);
await hold(C, 5000);
ok((await pay(C, CREATOR))?.reason === "insufficient", "coins still on hold (a deposit) can't pay");
await fund(D, 5000);
await db.exec(`update profiles set is_suspended = true where id = '${D}'`);
ok((await pay(D, CREATOR))?.reason === "suspended" && (await coin(D)).b === 5000, "a suspended member can't pay");
await db.exec(`update profiles set is_suspended = false where id = '${D}'`);
await db.exec(`insert into creator_memberships (creator_id, member_id, status, billing, price_cents, period_index, period_end) values ('${CREATOR}', '${D}', 'removed', 'sub', 1000, 1, now())`);
ok((await pay(D, CREATOR))?.reason === "removed" && (await coin(D)).b === 5000, "a member the creator removed can't pay");
ok((await pay(A, A))?.reason === "invalid", "nobody subscribes to themselves");
ok((await pay(A, CREATOR, { total: 999 }))?.reason === "invalid", "a total that isn't price + fee is refused");

// ── renewal inside the window extends from the current end ──
await db.exec(`update creator_memberships set period_end = now() + interval '1 day' where member_id = '${A}' and creator_id = '${CREATOR}'`);
const before = Date.parse((await membership(A, CREATOR)).period_end);
const rn = await pay(A, CREATOR, { source: "auto" });
const after = Date.parse((await membership(A, CREATOR)).period_end);
ok(rn?.ok === true && Math.abs(after - before - 30 * 86400e3) < 60e3, "a renewal in the last days extends from the current end by the period");
ok((await coin(A)).b === 2800, "and takes the price + fee once more");
ok(!!(await one("select 1 x from ai_product_ledger where user_id = $1 and kind = 'purchase' and note like '%renewed%'", [A])), "an automatic renewal is labelled as such");

// ── a settle that refuses rolls the debit back ──
await fund(U(5), 5000);
await db.exec(`create or replace function public.settle_sub_purchase(p_reference text, p_paid_minor bigint, p_paid_currency text, p_provider_ref text) returns jsonb language plpgsql as $$ begin return jsonb_build_object('ok', false, 'reason', 'forced'); end $$`);
const forced = await pay(U(5), CREATOR);
const c5 = await coin(U(5));
ok((forced?.ok !== true) && c5.b === 5000, "a refused settle takes no coins (the whole payment rolls back)");
ok(!(await one("select 1 x from sub_purchases where subscriber_id = $1", [U(5)])), "and leaves no purchase row");

// ── the ledger kind belongs to Frenz Coin only, and only negative ──
ok(!!(await db.query("insert into ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency) values ($1, 'frenz_coin', 'purchase', 'settled', 100, 0, 'USD')", [A]).then(() => null, (e) => e.message)), "a positive 'purchase' row is refused");

// ── service role only ──
const g = await one(`select has_function_privilege('authenticated', 'public.pay_sub_with_coins(uuid, uuid, text, integer, integer, integer, integer, integer, integer, smallint, uuid, text, integer)', 'execute') a, has_table_privilege('authenticated', 'public.coin_autorenewals', 'select') b`);
ok(g && !g.a && !g.b, "neither the function nor the auto-renew table is reachable by a member");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
