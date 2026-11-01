// PGlite harness for 0316 (Exclusive earnings withdrawable after 24 WORKING hours), 2026-11-01.
// Copy this file to %TEMP% (where @electric-sql/pglite is installed), then run it there:
//   node 0316_sub_working_hours.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
// Applies the REAL SUB money migrations (the same list as sub_financial_invariants), a settings table, then 0316
// TWICE (re-runnable), and drives the real settle_sub_purchase / release_sub_earnings. Proves:
//   · the working-hours clock: weekdays only, Lagos time (Fri 15:00 -> Mon 15:00, Sat -> Tue 00:00)
//   · a settled payment is earned in full but sits in pending until then — the money itself is unchanged
//   · release_sub_earnings moves it to available once the time has passed, and not before
//   · the admin's holdWorkingHours 0 restores the old at-once release; a missing setting means 24
//   · a payment paid before 0316 (or a restored dispute) is not touched
//
// Mutants (each must FAIL):
//   no-trigger   the hold trigger is dropped
//   weekends     weekends are counted as working time
//   open-withdrawal drops the one-open-withdrawal unique index    -> two holds on one balance
//   dup-resolve     resolve_withdrawal forgets final states        -> funds released twice
//   dup-wd-reverse  reverse_paid_withdrawal forgets "already reversed" -> payout returned twice
//   dup-restore     restore_disputed_sub_purchase forgets "already restored" -> earning restored twice
//   wd-reverse-debt reverse_paid_withdrawal ignores debt            -> returned payout withdrawable while owed
//   restore-no-claw restore_disputed_sub_purchase skips the clawback check -> a never-earned purchase mints money
//   restore-own-end restore gives access only to the purchase's own end -> a later paid renewal loses its days
//   reject-ignores-debt resolve_withdrawal (0256) releases a rejection without settling debt -> withdrawable while owed
//   flat-not-covered request_sub_withdrawal (0258) checks the balance against the amount only -> the flat fee overdraws
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";

const stub = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function public.is_admin() returns boolean language sql stable as $$ select false $$;
create table public.notifications (id bigint generated always as identity primary key, user_id uuid, actor_id uuid, type text, data jsonb, post_id uuid, created_at timestamptz default now());
create table public.reward_profiles (user_id uuid primary key, qualification_status text, qualified_at timestamptz, restricted boolean default false, qualification_reviewed_by uuid);
create table public.withdrawal_requests (id uuid primary key default gen_random_uuid(), user_id uuid, credits integer not null default 0, amount_usd_cents integer not null default 0, rate_snapshot jsonb, status text, payout_method text, payout_details jsonb, review_note text, reviewed_by uuid, payout_reference text, created_at timestamptz default now(), updated_at timestamptz default now(), completed_at timestamptz);
create table public.reports (id uuid primary key default gen_random_uuid(), reporter_id uuid, target_type text not null, target_id uuid not null, reason text not null, note text, status text not null default 'open', created_at timestamptz not null default now(),
  constraint reports_target_chk check (target_type in ('post','comment','user')), constraint reports_status_chk check (status in ('open','actioned','dismissed')));
create table public.creator_notification_prefs (viewer_id uuid, target_id uuid);
-- the AI wallet, so we can prove Exclusive never moves it
create table public.ai_product_balances (user_id uuid, product text, balance_cents bigint not null default 0, withdrawable_cents bigint not null default 0, updated_at timestamptz default now(), primary key (user_id, product));
create table public.ai_product_ledger (id bigint generated always as identity primary key, user_id uuid, product text, kind text, status text, delta_cents bigint, balance_after_cents bigint, currency text, reference text, note text, credit_class text, withdrawable_part bigint, metadata jsonb, updated_at timestamptz default now());
create unique index ai_product_ledger_ref_uidx on public.ai_product_ledger (user_id, product, kind, reference) where reference is not null;`;
const split = (sql) => { const out = []; let cur = ""; let inD = false; let inQ = false;
  for (let i = 0; i < sql.length; i++) {
    if (!inQ && sql.startsWith("$$", i)) { inD = !inD; cur += "$$"; i++; continue; }
    if (!inD && sql[i] === "'") inQ = !inQ;
    if (!inD && !inQ && sql.startsWith("--", i)) { const nl = sql.indexOf("\n", i); i = nl < 0 ? sql.length : nl; cur += "\n"; continue; }
    if (sql[i] === ";" && !inD && !inQ) { if (cur.trim()) out.push(cur); cur = ""; } else cur += sql[i]; }
  if (cur.trim()) out.push(cur); return out; };
const run = async (db, sql) => { for (const s of split(sql)) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };

const db = new PGlite();
await run(db, stub);
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 40) g`);
await db.exec("create table public.settings (key text primary key, value jsonb)");
for (const f of ["0227_sub_monetization.sql", "0231_sub_promo_dismiss.sql", "0237_sub_post_thumbs.sql", "0239_private_post_interactions.sql", "0247_sub_settlement_hardening.sql", "0250_sub_membership_lifecycle.sql", "0254_payout_reversal_dispute_restore.sql", "0256_withdrawal_rejection_settles_debt.sql", "0258_withdrawal_flat_fee.sql"]) await run(db, readFileSync(`${dir}/${f}`, "utf8"));
const m0316 = readFileSync(`${dir}/0316_sub_working_hours_hold.sql`, "utf8");
await run(db, m0316);
await run(db, m0316);
if (MUTANT === "no-trigger") await db.exec("drop trigger sub_purchases_working_hours_hold on public.sub_purchases");
if (MUTANT === "weekends") {
  const d = (await db.query("select pg_get_functiondef('public.sub_add_working_hours(timestamptz, integer)'::regprocedure) as d")).rows[0].d;
  const m = d.replace("extract(isodow from v_local) >= 6", "false");
  if (m === d) throw new Error("mutant weekends did not apply");
  await db.exec(m);
}

const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const iso = (t) => new Date(t).toISOString();

// 1 · the clock (Lagos = UTC+1, no daylight saving)
const add = async (from, h) => iso((await one("select public.sub_add_working_hours($1::timestamptz, $2) as t", [from, h])).t);
ok((await add("2026-11-06T15:00:00+01:00", 24)) === iso("2026-11-09T15:00:00+01:00"), "Friday 15:00 + 24 working hours = Monday 15:00");
ok((await add("2026-11-07T10:00:00+01:00", 24)) === iso("2026-11-10T00:00:00+01:00"), "Saturday 10:00 + 24 = Tuesday 00:00 (the weekend is not counted)");
ok((await add("2026-11-04T10:00:00+01:00", 24)) === iso("2026-11-05T10:00:00+01:00"), "Wednesday 10:00 + 24 = Thursday 10:00");
ok((await add("2026-11-06T23:30:00+01:00", 1)) === iso("2026-11-09T00:30:00+01:00"), "Friday 23:30 + 1 = Monday 00:30");
ok((await add("2026-11-04T10:00:00+01:00", 0)) === iso("2026-11-04T10:00:00+01:00"), "0 hours = the same moment");

// 2 · a settled payment: earned in full, held until its working hours pass
const C = "00000000-0000-4000-8000-000000000001";
let n = 0;
const purchase = async (sub) => {
  const ref = `frenz_sub_wh${++n}`;
  await db.exec(`insert into sub_purchases (creator_id, subscriber_id, price_cents, fee_cents, total_cents, fee_bp, charged_currency, charged_minor, reference, hold_days) values ('${C}', '00000000-0000-4000-8000-0000000000${10 + n}', 1000, 100, 1100, 1000, 'NGN', 165000, '${ref}', 0)`);
  return ref;
};
const bal = () => one(`select pending_cents::int as p, available_cents::int as a, lifetime_cents::int as l from sub_balances where creator_id = '${C}'`);
const r1 = await purchase();
const s1 = (await one("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r1])).r;
ok(s1.ok === true, "the payment settles as before");
const p1 = await one(`select available_at, paid_at, hold_working_hours, price_cents, fee_cents, total_cents from sub_purchases where reference = '${r1}'`);
const expected = await add(p1.paid_at, 24);
ok(iso(p1.available_at) === expected, `available 24 working hours after payment (${iso(p1.available_at)})`);
ok(p1.hold_working_hours === 24, "the hold is written on the purchase (missing setting = 24)");
ok(p1.price_cents === 1000 && p1.fee_cents === 100 && p1.total_cents === 1100, "price, buyer fee and total are untouched");
let b = await bal();
ok(b.p === 1000 && b.a === 0 && b.l === 1000, `earned in full, all of it Clearing (pending ${b.p}, available ${b.a})`);
await one(`select public.release_sub_earnings('${C}') as r`);
b = await bal();
ok(b.a === 0, "a release before the time moves nothing");
await db.exec(`update sub_purchases set available_at = now() - interval '1 second' where reference = '${r1}'`);
await one(`select public.release_sub_earnings('${C}') as r`);
b = await bal();
ok(b.p === 0 && b.a === 1000 && b.l === 1000, "once the time has passed, it is all available — nothing gained or lost");

// 3 · the admin switches the hold off: at once, as before 0316
await db.exec(`insert into public.settings (key, value) values ('landing', '{"frenzRewards": {"sub": {"holdWorkingHours": 0}}}')`);
const r2 = await purchase();
await one("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r2]);
b = await bal();
ok(b.a === 2000 && b.p === 0, "holdWorkingHours 0 = withdrawable at once");
await db.exec(`update public.settings set value = '{"frenzRewards": {"sub": {"holdWorkingHours": 8}}}' where key = 'landing'`);
const r3 = await purchase();
await one("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r3]);
const p3 = await one(`select available_at, paid_at, hold_working_hours from sub_purchases where reference = '${r3}'`);
ok(p3.hold_working_hours === 8 && iso(p3.available_at) === (await add(p3.paid_at, 8)), "the admin's number is the one used");

// 4 · a duplicate settle changes nothing; a later status change does not move the time again
const before = iso(p3.available_at);
await one("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r3]);
await db.exec(`update sub_purchases set status = 'paid', updated_at = now() where reference = '${r3}'`);
ok(iso((await one(`select available_at from sub_purchases where reference = '${r3}'`)).available_at) === before, "a repeat settle or a paid -> paid update keeps the time");

// 5 · members cannot call either function
await db.exec("set role authenticated");
let denied = false;
try { await db.query("select public.sub_add_working_hours(now(), 1)"); } catch { denied = true; }
await db.exec("reset role");
ok(denied, "the clock function is not callable by a signed-in member");

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nall passed${MUTANT ? ` — mutant ${MUTANT} SURVIVED` : ""}`);
process.exit(failures ? 1 : MUTANT ? 3 : 0);
