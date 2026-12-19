// 0362 — Financial Ecosystem 2.0, against the REAL coin functions in PGlite:
//   web-funded coins still withdraw, Apple-bought coins never do, Exclusive is never paid in coins, and Apple-bought
//   coins are restricted (never sent, converted or spent on Marketplace goods; spent last).
// Run from a folder where @electric-sql/pglite is installed, next to credit_wallet.shared.mjs:
//   node 0362_apple_iap.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-settle      the deferred Apple trigger is dropped        -> Apple coins are sent away / buy Marketplace goods
//   no-policy      the ledger policy guard is dropped           -> Exclusive paid in coins
//   store-allowed  Marketplace purchases leave the restricted list -> Apple coins buy goods used outside the app
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { closeoutMigration, coinMigration, depositMigration, depositPrerequisites, giftMigration, migration, pinMigration, scopeMigration, split, STUB, U, walletStatements } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const db = new PGlite();
const run = async (stmts) => { for (const s of stmts) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const rpc = async (sql, params = []) => Object.values((await one(sql, params)) ?? {})[0];
const throws = async (sql, params = []) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const execThrows = async (sql) => { try { await db.exec(sql); return null; } catch (e) { try { await db.exec("rollback"); } catch {} return e.message; } };
const read = (f) => readFileSync(`${dir}/${f}`, "utf8");
const stmt = (file, startsWith) => { const s = split(read(file)).find((x) => x.trim().startsWith(startsWith)); if (!s) throw new Error(`${file}: no statement ${startsWith}`); return s; };
const hold284 = (d) => split(readFileSync(`${d}/0284_frenz_coin_deposit_hold.sql`, "utf8"));

await run(split(STUB));
await run([
  "grant usage on schema auth to anon, authenticated, service_role",
  "alter default privileges in schema public grant all on tables to anon, authenticated, service_role",
  "alter default privileges in schema public grant all on functions to anon, authenticated, service_role",
]);
await run(walletStatements(dir));
await run(depositPrerequisites(dir));
await run([
  "create table public.share_links (token text primary key)",
  stmt("0187_rewards_referrals.sql", "create table if not exists public.referral_attributions"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_accounts"),
  stmt("0255_rewards_v2.sql", "create table if not exists public.affiliate_commissions"),
  stmt("0255_rewards_v2.sql", "create or replace function public.queue_affiliate_commission("),
  "create or replace function public.process_reward_event(p_event text, p_actor uuid, p_source_type text, p_source_id text, p_metadata jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$ begin return '[]'::jsonb; end $$",
]);
for (const m of [migration, coinMigration, depositMigration, scopeMigration, pinMigration, closeoutMigration, hold284]) { await run(m(dir)); await run(m(dir)); }
await run(giftMigration(dir));
// 0320's ledger kinds (adds 'purchase'), as the live database has them
await run(split(read("0320_wallet_subscriptions.sql")).filter((x) => /^alter table public\.ai_product_ledger (drop|add) constraint (if exists )?ai_product_ledger_(kind|sign|purchase_coin)_chk/.test(x.trim())));
await db.exec(`create table if not exists public.payment_provider_events (provider text not null, event_id text not null, primary key (provider, event_id))`);
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 60) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);

const TRANSFER = { enabled: true, version: 1, percentBp: 0, lowThresholdCents: 10000, highThresholdCents: 50000, flatBelowCents: 0, flatMidCents: 0, flatAboveCents: 0, minCents: 1, maxCents: 500000, dailyMaxCents: 10000000 };
const WITHDRAW = { enabled: true, version: 1, percentBp: 600, flatCents: 0, minCents: 1, maxCents: 500000, maxPerDay: 50, maxMonthCents: 100000000, requireQualification: false, requireEmailConfirmed: true, payoutCurrency: "NGN", payoutMinorPerUsd: null };
const RULES = { version: 1, fcToFgc: { rateNum: 1, rateDen: 1, feeBp: 200, feeFlat: 0, minIn: 1, maxIn: 1_000_000, dailyMaxIn: 3_000_000 }, fgcToFc: { rateNum: 1, rateDen: 1, feeBp: 500, feeFlat: 1, minIn: 1, maxIn: 1_000_000, dailyMaxIn: 3_000_000 } };
const ADMIN = U(59);
const A = U(1), B = U(2), C = U(3);

const coin = async (u) => (await one("select balance_cents::int b, pending_cents::int p, apple_restricted_cents::int a from ai_product_balances where user_id = $1 and product = 'frenz_coin'", [u])) ?? { b: 0, p: 0, a: 0 };
const fund = (u, cents, ref) => rpc("select adjust_coin_balance($1, $2, $3, 'test funding', $4, false)", [u, cents, ref, ADMIN]);
const wallet = (u) => rpc("select ensure_wallet_number($1)", [u]);
const send = (from, to, cents, key) => db.query("select transfer_coins($1, $2, $3, $4, null, $5::jsonb) r", [from, to, cents, key, JSON.stringify(TRANSFER)]).then((r) => r.rows[0].r, (e) => ({ ok: false, error: e.message }));
const withdraw = (u, cents, key) => db.query("select request_coin_withdrawal($1, $2, 'paystack', '{\"bankCode\": \"058\", \"accountNumber\": \"0123456789\"}'::jsonb, $3, $4::jsonb) r", [u, cents, key, JSON.stringify(WITHDRAW)]).then((r) => r.rows[0].r, (e) => ({ ok: false, error: e.message }));
/** One purchase paid in coins, written the way pay_with_coins and store_reserve_order write it, in its own transaction. */
const spend = (u, cents, purpose, ref) =>
  execThrows(`begin;
    select set_config('frenz.coin_writer', 'on', true);
    update ai_product_balances set balance_cents = balance_cents - ${cents} where user_id = '${u}' and product = 'frenz_coin';
    insert into ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, withdrawable_part, metadata)
      select '${u}', 'frenz_coin', 'purchase', 'settled', -${cents}, balance_cents, 'USD', '${ref}', 0, '{"purpose": "${purpose}"}'::jsonb from ai_product_balances where user_id = '${u}' and product = 'frenz_coin';
    commit;`);
const invariants = async (label) => {
  const bad = await q(`select b.user_id, b.balance_cents, b.pending_cents, b.apple_restricted_cents, coalesce(l.s, 0) s from ai_product_balances b
    left join (select user_id, product, sum(delta_cents) s from ai_product_ledger group by user_id, product) l on l.user_id = b.user_id and l.product = b.product
    where b.product = 'frenz_coin' and (b.balance_cents <> coalesce(l.s, 0) or b.balance_cents < 0 or b.apple_restricted_cents > b.balance_cents - b.pending_cents or b.apple_restricted_cents < 0)`);
  ok(bad.length === 0, `${label}: balance = ledger, never negative, the Apple part within the available coins${bad.length ? " " + JSON.stringify(bad) : ""}`);
};

// ── before 0362: a withdrawal already in flight ──
await fund(C, 1000, "c-fund");
const w0 = await withdraw(C, 500, "pre-w");
ok(w0.ok, "before 0362 a withdrawal could be requested");

let apple = read("0362_apple_iap.sql");
if (MUTANT === "store-allowed") apple = apple.replace("in ('store', 'topup')", "in ('none')");
await run(split(apple));
await run(split(apple)); // re-runnable
if (MUTANT === "no-settle") await db.exec("drop trigger coin_apple_settle on public.ai_product_balances");
if (MUTANT === "no-policy") await db.exec("drop trigger ai_product_ledger_coin_policy on public.ai_product_ledger");

// ── coin withdrawals are preserved: one in flight resolves, a new one from web-funded coins works ──
const back = await rpc("select resolve_withdrawal($1, 'rejected', $2, 'test', null)", [w0.id, ADMIN]).catch((e) => ({ ok: false, error: e.message }));
ok(back?.ok !== false, `a withdrawal requested before 0362 still returns its coins (${JSON.stringify(back).slice(0, 80)})`);
ok((await coin(C)).b === 1000, "and the member has the coins back");
const w1 = await withdraw(C, 100, "post-w");
ok(w1.ok === true, `web-funded coins still withdraw after 0362 (${JSON.stringify(w1).slice(0, 80)})`);
await rpc("select resolve_withdrawal($1, 'rejected', $2, 'test', null)", [w1.id, ADMIN]);

// ── Exclusive is never paid in coins ──
const ex = await execThrows(`begin; select set_config('frenz.coin_writer', 'on', true);
  update ai_product_balances set balance_cents = balance_cents - 100 where user_id = '${C}' and product = 'frenz_coin';
  insert into ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
    values ('${C}', 'frenz_coin', 'purchase', 'settled', -100, 900, 'USD', 'coin-purchase:x', 'Exclusive subscription', 0, '{"creator_id": "${B}"}'::jsonb);
  commit;`);
ok(ex !== null && /exclusive_not_from_frenz_coin/.test(ex), `an Exclusive subscription paid in coins is refused (${ex})`);
ok((await coin(C)).b === 1000, "and nothing moved");

// ── Apple coins: granted once ──
const addTx = (id, u, cents) =>
  db.query(`insert into apple_iap_transactions (transaction_id, original_transaction_id, user_id, product_id, kind, environment, coin_cents, payload_sha256)
            values ($1, $1, $2, 'com.frenzsave.app.coins.1000', 'coin_pack', 'Sandbox', $3, 'x') on conflict do nothing`, [id, u, cents]);
await addTx("t1", A, 1000);
const g1 = await rpc("select grant_apple_coins('t1')");
const g2 = await rpc("select grant_apple_coins('t1')");
ok(g1.ok && !g1.already && g2.ok && g2.already, "an Apple purchase is granted once");
let s = await coin(A);
ok(s.b === 1000 && s.a === 1000, `1,000 coin cents, all Apple (${JSON.stringify(s)})`);
await invariants("after the grant");

// ── never sent, never converted, never Marketplace ──
const wB = await wallet(B);
const t1 = await send(A, wB, 100, "k1");
ok(!t1.ok, `sending Apple coins is refused (${t1.error ?? t1.reason})`);
const wa = await withdraw(A, 100, "apple-w");
ok(!wa.ok && /apple_restricted_coins/.test(wa.error ?? ""), `withdrawing Apple coins is refused (${wa.error ?? wa.reason})`);
const cv = await db.query("select convert_fgc($1, 'fc_to_fgc', 100, 'cv1', $2::jsonb, null) r", [A, JSON.stringify(RULES)]).then((r) => r.rows[0].r, (e) => ({ ok: false, error: e.message }));
ok(!cv.ok, `converting Apple coins to Gift Coin is refused (${cv.error ?? cv.reason})`);
const st = await spend(A, 100, "store", "store-1");
ok(st !== null && /apple_restricted_coins/.test(st), `Apple coins don't buy Marketplace goods (${st})`);
const tu = await spend(A, 100, "topup", "topup-1");
ok(tu !== null && /apple_restricted_coins/.test(tu), `nor airtime and bill top-ups (${tu})`);
ok((await coin(A)).b === 1000, "nothing moved");
await invariants("after the refusals");

// ── web coins still do all of that; Apple coins are spent last ──
await fund(A, 300, "a-web");
const t2 = await send(A, wB, 200, "k2");
ok(t2.ok === true, "web-funded coins still send");
ok((await spend(A, 50, "store", "store-2")) === null, "and still buy Marketplace goods");
const ww = await withdraw(A, 50, "web-w");
ok(ww.ok === true, "and still withdraw");
await rpc("select resolve_withdrawal($1, 'paid', $2, 'test', 'ref-1')", [ww.id, ADMIN]).catch(() => null);
s = await coin(A);
ok(s.b === 1000 && s.a === 1000, `the Apple part is untouched (${JSON.stringify(s)})`);
ok((await spend(A, 100, "store", "store-3")) !== null, "but Marketplace can't dip into the Apple part");
ok((await spend(A, 400, "ai_credits", "ai-1")) === null, "Apple coins pay for AI credits");
s = await coin(A);
ok(s.b === 600 && s.a === 600, `the Apple part shrinks only as far as it is spent (${JSON.stringify(s)})`);
ok((await spend(A, 100, "ad_campaign", "ad-1")) === null, "Apple coins pay for an Ad Campaign");
await invariants("after the spends");

// ── a refund takes back only what is left of the Apple part ──
await addTx("t2", A, 1000);
await rpc("select grant_apple_coins('t2')"); // 1,500, Apple 1,500
const r1 = await rpc("select revoke_apple_coins('t2', now(), 0)");
s = await coin(A);
ok(r1.taken === 1000 && s.b === 500 && s.a === 500, `a refund takes its 1,000 back (${JSON.stringify(r1)} ${JSON.stringify(s)})`);
ok((await rpc("select revoke_apple_coins('t2', now(), 0)")).already === true, "a second refund notice takes nothing");
await spend(A, 450, "ai_credits", "ai-2");
const r2 = await rpc("select revoke_apple_coins('t1', now(), 1)");
s = await coin(A);
ok(r2.taken === 50 && s.b === 0 && s.a === 0, `coins already spent stay spent, never below zero (${JSON.stringify(r2)} ${JSON.stringify(s)})`);
ok((await rpc("select grant_apple_coins('t1')")).ok === false, "a revoked purchase is never granted again");
await invariants("after the refunds");

// ── members can't call any of it ──
ok(!!(await throws("set role authenticated; select grant_apple_coins('t1')")), "a member cannot call grant_apple_coins");
await db.exec("reset role");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
