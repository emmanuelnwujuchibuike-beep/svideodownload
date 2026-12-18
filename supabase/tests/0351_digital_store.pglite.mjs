// 0351 — the digital code store's money functions against the REAL Frenz Coin wallet, in PGlite. Run from a folder
// under %TEMP% where @electric-sql/pglite is installed, next to credit_wallet.shared.mjs:
//   node 0351_digital_store.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the wallet exactly as the 0280 suite does (0278, 0279, 0280, 0281 verbatim, plus 0320's ledger kinds), then
// applies 0351 TWICE. Then: reserving (server price, country, balance, idempotency), settling only with a code,
// releasing by a compensating refund (never a delete), an admin refund of a delivered code, the guards, the grants, the
// notification type, and conservation of money after every step.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-idem          store_reserve_order forgets the earlier order under the same key -> a double tap pays twice
//   no-price-check   store_reserve_order ignores the price the member was shown          -> a changed price is charged
//   settle-no-code   store_settle_order settles without a stored code                    -> delivered with nothing to show
//   release-twice    store_release_order forgets an order already released               -> coins returned twice
//   0352-country-required  0352 still demands a country           -> a product with none can never be bought
//   0358-settle-uncompleted  a top-up settles on any supplier status   -> coins kept for airtime never sent
//   0358-idem-recipient      the same key for another phone number is "already done" -> the second number gets nothing
//   0358-code-idem-topup     a code reserve under a top-up's key is "already done"    -> a card is never bought
//   0358-no-switch           store_reserve_topup ignores the owner's top-up switch     -> sold while switched off
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { coinMigration, depositMigration, depositPrerequisites, migration, scopeMigration, split, STUB, U, walletStatements } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const db = new PGlite();
const run = async (stmts) => { for (const s of stmts) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const rpc = async (sql, params = []) => { try { return Object.values((await one(sql, params)) ?? {})[0]; } catch (e) { return { ok: false, reason: "exception", error: e.message }; } };
const throws = async (sql, params = []) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
const read = (f) => readFileSync(`${dir}/${f}`, "utf8");
const stmt = (file, startsWith) => { const s = split(read(file)).find((x) => x.trim().startsWith(startsWith)); if (!s) throw new Error(`${file}: no statement ${startsWith}`); return s; };

let store = read("0351_digital_store.sql");
const mutate = (from, to) => { if (!store.includes(from)) { console.log("mutant anchor missing:", from.slice(0, 80)); process.exit(3); } store = store.replace(from, to); };
if (MUTANT === "no-idem") mutate("select * into v_prior from public.store_orders where user_id = p_user and idem = p_idem", "select * into v_prior from public.store_orders where false");
if (MUTANT === "no-idem") mutate("create unique index if not exists store_orders_idem_uidx on public.store_orders (user_id, idem)", "create index if not exists store_orders_idem_uidx on public.store_orders (user_id, idem)");
if (MUTANT === "no-price-check") mutate("if v_prod.price_cents <> p_expected_cents then", "if false then");
if (MUTANT === "settle-no-code") mutate("if not exists (select 1 from public.store_order_codes where order_id = p_order) then", "if false then");
if (MUTANT === "release-twice") mutate("if v_o.status in ('failed', 'refunded') then return jsonb_build_object('ok', true, 'already', true, 'status', v_o.status)", "if false then return null");
const storeStatements = split(store);

await run(split(STUB));
await run(walletStatements(dir));
await run(depositPrerequisites(dir));
await run([
  "create table public.share_links (token text primary key)",
  stmt("0187_rewards_referrals.sql", "create table if not exists public.referral_attributions"),
  "create or replace function public.process_reward_event(p_event text, p_actor uuid, p_source_type text, p_source_id text, p_metadata jsonb default '{}'::jsonb) returns jsonb language plpgsql as $$ begin return '[]'::jsonb; end $$",
]);
await run(migration(dir));
await run(coinMigration(dir));
await run(depositMigration(dir));
await run(scopeMigration(dir));
// 0320: the ledger kinds restated with 'purchase' (and its sign / coin-only rules)
await run([
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_kind_chk"),
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger add constraint ai_product_ledger_kind_chk"),
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_sign_chk"),
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger add constraint ai_product_ledger_sign_chk"),
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_purchase_coin_chk"),
  stmt("0320_wallet_subscriptions.sql", "alter table public.ai_product_ledger add constraint ai_product_ledger_purchase_coin_chk"),
]);
// what 0351 needs from Supabase itself: the storage bucket table and the three API roles
await run([
  "create schema if not exists storage",
  "create table if not exists storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])",
  "do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if; if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if; if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if; end $$",
]);
await run(storeStatements);
await run(storeStatements);
ok(true, "0351 applies twice");

await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 5) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);

const A = U(1);
const C = U(3);
const seed = async (user, cents) => {
  await db.exec(`select public.ensure_coin_wallet('${user}')`);
  await db.exec(`select set_config('frenz.coin_writer', 'on', false)`);
  await db.exec(`update public.ai_product_balances set balance_cents = ${cents} where user_id = '${user}' and product = 'frenz_coin'`);
  await db.exec(`select set_config('frenz.coin_writer', 'off', false)`);
};
const bal = async (user) => Number((await one(`select balance_cents from public.ai_product_balances where user_id = $1 and product = 'frenz_coin'`, [user]))?.balance_cents ?? 0);
const ledgerSum = async (user) => Number((await one(`select coalesce(sum(delta_cents), 0) as s from public.ai_product_ledger where user_id = $1 and product = 'frenz_coin'`, [user])).s);
const conserved = async (user, seeded, label) => ok((await bal(user)) === seeded + (await ledgerSum(user)), `conservation: balance = seeded + Σ ledger (${label})`);

await db.exec(`update public.store_suppliers set enabled = true where id = 'aphrogift'`);
const P1 = (await one(`insert into public.store_products (supplier_id, supplier_product_id, name, price_cents, redemption_country, enabled, wholesale_minor, wholesale_currency) values ('aphrogift', 'p1', 'Test card $10', 1000, 'US', true, 1400000, 'NGN') returning id`)).id;
const P2 = (await one(`insert into public.store_products (supplier_id, supplier_product_id, name, price_cents, redemption_country, enabled) values ('aphrogift', 'p2', 'Other card', 500, 'NG', true) returning id`)).id;
await seed(A, 2500);

const reserve = (product, idem, cents, country, user = A) => rpc(`select public.store_reserve_order($1, $2, $3, $4, $5)`, [user, product, idem, cents, country]);

// ── reserve ─────────────────────────────────────────────────────────────────
const r1 = await reserve(P1, "idem_aaaaaaaaaaaa", 1000, "US");
ok(r1.ok === true && r1.status === "reserved" && /^frzord_[0-9a-f]{32}$/.test(r1.reference), "a reserve opens a reserved order with a frzord_ reference");
ok((await bal(A)) === 1500, "the coins leave the wallet at once (2500 → 1500)");
const l1 = await one(`select kind, status, delta_cents, reference from public.ai_product_ledger where user_id = $1 and reference = $2`, [A, r1.reference]);
ok(l1?.kind === "purchase" && l1.status === "reserved" && Number(l1.delta_cents) === -1000, "a purchase ledger row, status reserved, −1000");
ok(r1.reference.length <= 40, "the reference fits DT One's 40-character external_id");

const again = await reserve(P1, "idem_aaaaaaaaaaaa", 1000, "US");
ok(again.ok === true && again.already === true && again.order_id === r1.order_id, "the same key again returns the FIRST order");
ok((await bal(A)) === 1500, "🔴 a double tap pays once");
ok((await reserve(P2, "idem_aaaaaaaaaaaa", 500, "NG")).reason === "idempotency_conflict", "the same key for another product is refused");

ok((await reserve(P1, "idem_bbbbbbbbbbbb", 900, "US")).reason === "price_changed", "🔴 a price other than the server's is refused");
ok((await reserve(P1, "idem_cccccccccccc", 1000, "GB")).reason === "country_mismatch", "a different redemption country is refused");
ok((await bal(A)) === 1500, "refusals take nothing");

const r2 = await reserve(P1, "idem_dddddddddddd", 1000, "US");
ok(r2.ok === true && (await bal(A)) === 500, "a second order (500 left)");
const r3 = await reserve(P1, "idem_eeeeeeeeeeee", 1000, "US");
ok(r3.reason === "insufficient" && Number(r3.available) === 500 && Number(r3.needed) === 1000, "🔴 not enough coins: refused with what is available");
await conserved(A, 2500, "after reserves");

// ── supplier / product switches ─────────────────────────────────────────────
await db.exec(`update public.store_suppliers set paused_reason = 'insufficient_balance' where id = 'aphrogift'`);
ok((await reserve(P2, "idem_ffffffffffff", 500, "NG")).reason === "supplier_paused", "a paused supplier sells nothing");
await db.exec(`update public.store_suppliers set paused_reason = null where id = 'aphrogift'`);
await db.exec(`update public.store_products set enabled = false where id = '${P2}'`);
ok((await reserve(P2, "idem_gggggggggggg", 500, "NG")).reason === "unavailable", "a product switched off is unavailable");
ok(!!(await throws(`insert into public.store_products (supplier_id, supplier_product_id, name, enabled) values ('dtone', 'x', 'no price', true)`)), "a product cannot be switched on without a price and a country");

// ── settle ──────────────────────────────────────────────────────────────────
const settle = (order) => rpc(`select public.store_settle_order($1, 'ord_1', 'itm_1', 'delivered', 1400000, 'NGN', 1000, 'NGN 1400/USD')`, [order]);
ok((await settle(r1.order_id)).reason === "no_code", "🔴 no stored code = never delivered");
await db.exec(`insert into public.store_order_codes (order_id, ciphertext) values ('${r1.order_id}', 'v1.iv.tag.body')`);
const s1 = await settle(r1.order_id);
ok(s1.ok === true, "settles once the code is stored");
ok((await one(`select status from public.ai_product_ledger where reference = $1 and kind = 'purchase'`, [r1.reference]))?.status === "settled", "the reservation becomes settled");
const o1 = await one(`select status, cost_minor, cost_currency, cost_usd_cents from public.store_orders where id = $1`, [r1.order_id]);
ok(o1?.status === "delivered" && Number(o1.cost_minor) === 1400000 && o1.cost_currency === "NGN" && Number(o1.cost_usd_cents) === 1000, "delivered, with the supplier cost recorded");
ok((await settle(r1.order_id)).already === true, "settling again changes nothing");
ok(!!(await throws(`update public.store_order_codes set ciphertext = 'x' where order_id = '${r1.order_id}'`)), "a stored code cannot be rewritten");
ok(!!(await throws(`delete from public.store_order_codes where order_id = '${r1.order_id}'`)), "a stored code cannot be deleted");

// ── release (a definite supplier failure) ───────────────────────────────────
const release = (order, status = "failed", actor = null) => rpc(`select public.store_release_order($1, $2, 'supplier refused', $3)`, [order, status, actor]);
const rel = await release(r2.order_id);
ok(rel.ok === true && (await bal(A)) === 1500, "🔴 a failed order gives the coins back (500 → 1500)");
const refundRow = await one(`select kind, status, delta_cents from public.ai_product_ledger where reference = $1 and kind = 'refund'`, [r2.reference]);
ok(refundRow && Number(refundRow.delta_cents) === 1000 && refundRow.status === "settled", "by a compensating refund row (+1000)");
ok((await one(`select status from public.ai_product_ledger where reference = $1 and kind = 'purchase'`, [r2.reference]))?.status === "refunded", "the original row is kept, marked refunded");
const rel2 = await release(r2.order_id);
ok(rel2?.ok === true && rel2.already === true && (await bal(A)) === 1500, "🔴 releasing again returns nothing more");
ok(!!(await throws(`delete from public.ai_product_ledger where reference = '${r2.reference}'`)), "ledger rows are permanent");
ok((await settle(r2.order_id)).reason === "not_settleable", "a released order can never be settled afterwards");
await conserved(A, 2500, "after release");

// ── an admin refund of a delivered code ─────────────────────────────────────
ok((await release(r1.order_id)).reason === "delivered", "code cannot refund a delivered order on its own");
const adm = await release(r1.order_id, "refunded", U(2));
ok(adm.ok === true && (await bal(A)) === 2500, "an admin refund of a delivered code returns the coins");
await conserved(A, 2500, "after admin refund");

// ── finance totals, funding evidence, grants, notification type ─────────────
const r4 = await reserve(P1, "idem_hhhhhhhhhhhh", 1000, "US");
const t = await rpc(`select public.store_finance_totals()`);
ok(Number(t.store.reserved_cents) === 1000 && Number(t.store.reserved_count) === 1, "totals: one open reservation of 1000");
ok(Number(t.store.refunded_cents) === 2000 && Number(t.wallet.liabilities_cents) === 1500, "totals: refunds 2000, wallet liabilities 1500");
ok(r4.ok === true, "(open order for the totals)");
ok(!!(await throws(`insert into public.store_supplier_fundings (supplier_id, amount_minor, currency, funding_reference, status) values ('aphrogift', 100, 'NGN', 'ref-1', 'verified')`)), "🔴 a top-up cannot be verified without evidence");
ok(!(await throws(`insert into public.store_supplier_fundings (supplier_id, amount_minor, currency, funding_reference) values ('aphrogift', 100, 'NGN', 'ref-1')`)), "a top-up can be recorded");
ok(!!(await throws(`insert into public.store_supplier_fundings (supplier_id, amount_minor, currency, funding_reference) values ('aphrogift', 100, 'NGN', 'ref-1')`)), "the same funding reference twice is refused");
for (const fn of ["store_reserve_order(uuid, uuid, text, bigint, text)", "store_settle_order(uuid, text, text, text, bigint, text, bigint, text)", "store_release_order(uuid, text, text, uuid)", "store_finance_totals()"]) {
  const g = await one(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as b, has_function_privilege('service_role', 'public.${fn}', 'execute') as c`);
  ok(!g.a && !g.b && g.c, `only the service role may call ${fn.split("(")[0]}`);
}
const tg = await one(`select has_table_privilege('authenticated', 'public.store_order_codes', 'select') as a, has_table_privilege('anon', 'public.store_orders', 'select') as b`);
ok(!tg.a && !tg.b, "members cannot read codes or orders directly");
ok(!(await throws(`insert into public.notifications (user_id, type) values ('${A}', 'store_order_update')`)), "the notification type store_order_update is accepted");
ok(!!(await throws(`insert into public.notifications (user_id, type) values ('${A}', 'made_up_type')`)), "teeth: an unknown notification type is refused");
ok((await one(`select public from storage.buckets where id = 'store-evidence'`))?.public === false, "the evidence bucket is private");

// ── 0352: the store runs by itself ───────────────────────────────────────────
let runs = read("0352_store_runs_itself.sql");
if (MUTANT === "0352-country-required") {
  const from = "if v_prod.redemption_country is not null and upper(coalesce(p_country, '')) <> upper(v_prod.redemption_country) then";
  if (!runs.includes(from)) { console.log("mutant anchor missing: 0352 country"); process.exit(3); }
  runs = runs.replace(from, "if upper(coalesce(p_country, '')) <> upper(coalesce(v_prod.redemption_country, '')) or v_prod.redemption_country is null then");
}
await db.exec(`update public.store_suppliers set enabled = false where id = 'dtone'`);
await run(split(runs));
await run(split(runs));
ok(true, "0352 applies twice");
ok((await one(`select enabled from public.store_suppliers where id = 'dtone'`))?.enabled === true, "0352: both suppliers are on without an admin switch");
const P3 = await throws(`insert into public.store_products (supplier_id, supplier_product_id, name, price_cents) values ('aphrogift', 'p3', 'No-country card', 700)`);
ok(P3 === null, "0352: a synced product with a price goes on sale by default, no country needed");
const p3 = (await one(`select id, enabled, price_auto from public.store_products where supplier_product_id = 'p3'`));
ok(p3?.enabled === true && p3?.price_auto === true, "0352: it is on, on the automatic price");
ok(!!(await throws(`insert into public.store_products (supplier_id, supplier_product_id, name, enabled) values ('dtone', 'y', 'still no price', true)`)), "teeth: 0352 still refuses a product on sale without a price");
await seed(C, 1000);
const rNoCountry = await reserve(p3.id, "idem_nocountry0001", 700, null, C);
ok(rNoCountry?.ok === true, "0352: a product with no country can be bought without one");
ok((await one(`select redemption_country from public.store_orders where id = $1`, [rNoCountry?.order_id ?? "00000000-0000-4000-8000-000000000000"]))?.redemption_country === null, "0352: its order keeps no country");
ok((await reserve(P1, "idem_nocountry0002", 1000, "GB", C))?.reason === "country_mismatch", "0352: a product that names a country still refuses another");
await conserved(C, 1000, "0352 buyer");

// ── 0353: a flat profit per sale ─────────────────────────────────────────────
await run(split(read("0353_store_flat_profit.sql")));
await run(split(read("0353_store_flat_profit.sql")));
const sup53 = await one(`select markup_cents, margin_bps from public.store_suppliers where id = 'aphrogift'`);
ok(Number(sup53?.markup_cents) === 100 && Number(sup53?.margin_bps) === 0, "0353: every sale earns $1 by default, no percentage on top");
ok(!!(await throws(`update public.store_suppliers set markup_cents = -1 where id = 'aphrogift'`)), "teeth: 0353 refuses a negative profit");

// ── 0358: airtime, data and bills (top-ups) ─────────────────────────────────
let topups = read("0358_mobile_topups.sql");
const mutate58 = (from, to) => { if (!topups.includes(from)) { console.log("mutant anchor missing:", from.slice(0, 80)); process.exit(3); } topups = topups.replace(from, to); };
if (MUTANT === "0358-settle-uncompleted") mutate58("if v_o.kind = 'topup' and upper(coalesce(p_supplier_status, '')) <> 'COMPLETED' then", "if false then");
if (MUTANT === "0358-idem-recipient") mutate58(" or v_prior.recipient <> p_recipient then", " then");
if (MUTANT === "0358-code-idem-topup") mutate58("if v_prior.kind <> 'code' or v_prior.product_id is distinct from p_product then", "if v_prior.product_id <> p_product then");
if (MUTANT === "0358-no-switch") mutate58("if not found or not v_sup.enabled or not v_sup.topups_enabled or v_sup.paused_reason is not null then", "if not found or not v_sup.enabled or v_sup.paused_reason is not null then");
await run(split(topups));
await run(split(topups));
ok(true, "0358 applies twice");
const sup58 = await one(`select topups_enabled, topup_margin_bps, topup_markup_cents from public.store_suppliers where id = 'dtone'`);
ok(sup58?.topups_enabled === true && Number(sup58.topup_margin_bps) === 600 && Number(sup58.topup_markup_cents) === 0, "0358: top-ups on, 6 % fee, no flat amount by default");
ok(!!(await throws(`update public.store_suppliers set topup_margin_bps = 9000 where id = 'dtone'`)), "teeth: 0358 refuses a top-up fee over 50 %");

const D = U(4);
await seed(D, 3000);
const topup = (idem, recipient, cents, opts = {}) =>
  rpc(`select public.store_reserve_topup($1, $2, 'dtone', $3, $4, $5, 'MTN Nigeria', $6, $7, 100000, 'NGN', null, $8)`, [opts.user ?? D, idem, opts.product ?? "11874", "MTN Nigeria 1,000 NGN", opts.service ?? "airtime", opts.kind ?? "mobile_number", recipient, cents]);
const t1 = await topup("idem_topup_000001", "+2348031234567", 120);
ok(t1?.ok === true && t1.status === "reserved" && (await bal(D)) === 2880, "0358: a top-up reserve takes the coins with the order (3000 → 2880)");
const tRow = await one(`select kind, product_id, service, recipient_kind, recipient, operator_name from public.store_orders where id = $1`, [t1?.order_id ?? "00000000-0000-4000-8000-000000000000"]);
ok(tRow?.kind === "topup" && tRow.product_id === null && tRow.service === "airtime" && tRow.recipient === "+2348031234567" && tRow.operator_name === "MTN Nigeria", "0358: a topup order with its recipient and no catalogue row");
ok((await one(`select metadata->>'purpose' as p from public.ai_product_ledger where reference = (select reference from public.store_orders where id = $1)`, [t1.order_id]))?.p === "topup", "0358: its ledger row says purpose topup");
const tAgain = await topup("idem_topup_000001", "+2348031234567", 120);
ok(tAgain?.already === true && tAgain.order_id === t1.order_id && (await bal(D)) === 2880, "🔴 0358: a double tap pays once");
ok((await topup("idem_topup_000001", "+2348039999999", 120))?.reason === "idempotency_conflict", "🔴 0358: the same key for another number is refused");
ok((await topup("idem_topup_000001", "+2348031234567", 120, { product: "99999" }))?.reason === "idempotency_conflict", "0358: the same key for another plan is refused");
ok((await reserve(P1, "idem_topup_000001", 1000, "US", D))?.reason === "idempotency_conflict", "🔴 0358: a gift-card reserve under a top-up's key is refused, not 'already done'");
ok((await topup("idem_topup_000002", "08031234567", 120))?.reason === "invalid", "0358: a phone number not in E.164 is refused");
ok((await topup("idem_topup_000003", "4501234567", 120, { service: "bill", kind: "account_number" }))?.ok === true, "0358: a bill to an account number is accepted");
ok((await topup("idem_topup_000004", "+2348031234567", 0))?.reason === "invalid", "0358: a zero price is refused");
ok((await topup("idem_topup_000005", "+2348031234567", 999999))?.reason === "insufficient", "0358: not enough coins is refused");
await db.exec(`update public.store_suppliers set topups_enabled = false where id = 'dtone'`);
ok((await topup("idem_topup_000006", "+2348031234567", 120))?.reason === "supplier_paused", "🔴 0358: the owner's top-up switch stops sales");
await db.exec(`update public.store_suppliers set topups_enabled = true where id = 'dtone'`);
ok(!!(await throws(`insert into public.store_orders (reference, user_id, idem, kind, supplier_id, supplier_product_id, product_name, price_cents) values ('frzord_x', '${D}', 'idem_bad_topup_01', 'topup', 'dtone', '1', 'x', 100)`)), "teeth: a topup order without a recipient is refused by the table");
ok(!!(await throws(`insert into public.store_orders (reference, user_id, idem, kind, supplier_id, supplier_product_id, product_name, price_cents) values ('frzord_y', '${D}', 'idem_bad_code_001', 'code', 'dtone', '1', 'x', 100)`)), "teeth: a code order without a product is refused by the table");

const settleT = (order, status) => rpc(`select public.store_settle_order($1, '9001', null, $2, 12000, 'USD', 120, null)`, [order, status]);
ok((await settleT(t1.order_id, "SUBMITTED"))?.reason === "not_completed", "🔴 0358: a top-up is never settled before the operator says COMPLETED");
ok((await settleT(t1.order_id, "COMPLETED"))?.ok === true, "0358: COMPLETED settles a top-up with no code");
ok((await one(`select status from public.store_orders where id = $1`, [t1.order_id]))?.status === "delivered", "0358: delivered");
ok((await settle(r4.order_id)).reason === "no_code", "0358: a gift-card order still needs its stored code");
const t5 = await topup("idem_topup_000007", "+2348031234567", 200);
ok((await release(t5.order_id))?.ok === true && (await bal(D)) === 3000 - 120 - 120, "0358: a failed top-up gives its coins back");
await conserved(D, 3000, "0358 buyer");
for (const fn of ["store_reserve_topup(uuid, text, text, text, text, text, text, text, text, bigint, text, text, bigint)", "store_settle_order(uuid, text, text, text, bigint, text, bigint, text)", "store_reserve_order(uuid, uuid, text, bigint, text)"]) {
  const g = await one(`select has_function_privilege('authenticated', 'public.${fn}', 'execute') as a, has_function_privilege('anon', 'public.${fn}', 'execute') as b, has_function_privilege('service_role', 'public.${fn}', 'execute') as c`);
  ok(!g.a && !g.b && g.c, `0358: only the service role may call ${fn.split("(")[0]}`);
}

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nall passed${MUTANT ? ` — but mutant ${MUTANT} should have failed` : ""}`);
process.exit(MUTANT ? (failures ? 0 : 1) : failures ? 1 : 0);
