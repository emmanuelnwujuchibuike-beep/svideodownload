// 0332 (Phase 4B, owner-approved 2026-11-30) — the Pro free trial's database rules, against the REAL functions in PGlite.
// Run like the other harnesses (a folder with @electric-sql/pglite, next to credit_wallet.shared.mjs):
//   node 0332_pro_trials.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the plan table (0004 + 0273 columns), then 0332 TWICE (it must be re-runnable). Pinned:
//   one trial per account forever · failed / abandoned / non-reusable / mismatched attempts never consume it · a second
//   paid attempt is refused, not activated · activation never overwrites another provider's live plan · an abandoned
//   tab never locks the account (30 min) · cancel keeps Pro to the end and blocks conversion · conversion never beats a
//   cancel · a shorter duration never moves the end before the consented date or change + 24 h, a longer one applies at
//   once · expiry ends trial rows only · service role only (no table or function reachable by anon / authenticated).
//
// --mutant=<name> breaks one thing and the run must FAIL:
//   double-trial     the consumed check AND the unique index are gone     -> a second trial is activated
//   no-reusable      the reusable-authorization check is gone             -> a non-reusable card activates a trial
//   overwrite-plan   the other-plan check is gone                         -> a wallet member's plan is overwritten
//   cancel-cuts      cancel removes the plan at once                      -> a cancelled member loses Pro early
//   shorten-early    the consented-date floor is ignored                  -> a shorter duration ends a trial early
//   claim-cancelled  conversion may claim a cancelled trial               -> a cancelled member would be charged
//   member-reads     authenticated may read the table                     -> card credentials are exposed
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { split, STUB } from "./credit_wallet.shared.mjs";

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
const only = (file, keep) => split(read(file)).filter((x) => keep.some((k) => k.test(x.trim())));
const fnDef = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutateFn = async (name, from, to) => { const d = await fnDef(name); const m = d.split(from).join(to); if (m === d) throw new Error(`mutant did not apply to ${name}`); await db.exec(m); };

await run(split(STUB));
await run(["alter table public.profiles add column role text not null default 'user'"]);
// the plan table, as production has it
await run(only("0004_monetization.sql", [/^do \$\$ begin\s+create type public\.(billing_plan|subscription_status)/, /^create table if not exists public\.subscriptions/, /^alter table public\.subscriptions add column/]));
await run(only("0273_site_plan_attempts.sql", [/^alter table public\.subscriptions add column/]));
// the migration under test, twice
await run(split(read("0332_pro_trials.sql")));
await run(split(read("0332_pro_trials.sql")));

// ── mutants ──
if (MUTANT === "double-trial") {
  await db.exec("drop index public.pro_trials_one_consumed_per_user_uidx");
  await mutateFn("activate_pro_trial", "where user_id = v.user_id and consumed_at is not null", "where false");
}
if (MUTANT === "no-reusable") await mutateFn("activate_pro_trial", "or p_reusable is not true", "");
if (MUTANT === "overwrite-plan") await mutateFn("activate_pro_trial", "if public.pro_trial_other_plan_current(v.user_id, p_now) then", "if false then");
if (MUTANT === "cancel-cuts") await mutateFn("cancel_pro_trial", "set cancel_at_period_end = true, updated_at = p_now", "set status = 'canceled', plan = 'free', updated_at = p_now");
if (MUTANT === "shorten-early") await mutateFn("pro_trial_effective_end", "greatest(p_started + make_interval(days => p_days), p_consented, p_min_end)", "p_started + make_interval(days => p_days)");
if (MUTANT === "claim-cancelled") await mutateFn("claim_trial_conversion", "if v.status <> 'active' then", "if v.status not in ('active', 'cancelled') then");
if (MUTANT === "member-reads") await db.exec("grant select on table public.pro_trials to authenticated");

// ── fixtures ──
const T0 = new Date("2026-12-01T12:00:00Z");
const at = (h) => new Date(T0.getTime() + h * 3_600_000).toISOString();
const DAY = 24;
let seq = 0;
const member = async () => {
  const id = (await one("select gen_random_uuid() id")).id;
  await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `m${++seq}@example.com`]);
  await db.query("insert into public.profiles (id, handle) values ($1, $2)", [id, `m${seq}`]);
  return id;
};
const begin = (u, ref, now, days = 3) => rpc("select begin_pro_trial_attempt($1, $2, 20000, 'ngn', 10, 'usd', 2000, $3, $4::timestamptz)", [u, ref, days, now]);
const PAID = { amount: 20000, currency: "NGN", channel: "card", reusable: true, auth: "AUTH_secret_code" };
const activate = (ref, now, o = {}) => {
  const p = { ...PAID, txn: 1000 + seq, days: 3, ...o };
  return rpc("select activate_pro_trial($1, $2, $3, $4, $5, $6, 'CUS_x', 'm@example.com', $7, '4081', 'visa', 'NG', 'sighash', $8, $9::timestamptz)", [ref, p.txn, p.amount, p.currency, p.channel, p.reusable, p.auth, p.days, now]);
};
const trial = (ref) => one("select * from public.pro_trials where reference = $1", [ref]);
const sub = (u) => one("select plan::text, status::text, provider, current_period_end, cancel_at_period_end from public.subscriptions where user_id = $1", [u]);
const role = async (u) => (await one("select role from public.profiles where id = $1", [u])).role;
const consumed = async (u) => Number((await one("select count(*) n from public.pro_trials where user_id = $1 and consumed_at is not null", [u])).n);
const iso = (d) => new Date(d).toISOString();

// ── 1. failed, abandoned, mismatched and non-reusable attempts never consume the trial ──
const A = await member();
ok((await begin(A, "frenz_trial_a1", at(0)))?.ok === true, "an attempt starts")
ok((await begin(A, "frenz_trial_a2", at(0.1)))?.reason === "open_attempt", "a second attempt while one is open answers open_attempt (one open checkout)");
ok((await activate("frenz_trial_a1", at(0.2), { amount: 19999 }))?.reason === "amount_mismatch", "a different amount is refused");
ok((await trial("frenz_trial_a1")).status === "failed" && (await consumed(A)) === 0, "the mismatched payment does not consume the trial");
ok((await begin(A, "frenz_trial_a3", at(0.3)))?.ok === true, "after a failed attempt the member can try again");
ok((await activate("frenz_trial_a3", at(0.4), { reusable: false }))?.reason === "not_reusable", "a non-reusable authorization is refused");
const a3 = await trial("frenz_trial_a3");
ok(a3.status === "not_reusable" && a3.authorization_code === null && (await consumed(A)) === 0, "non-reusable: no trial consumed and no authorization stored");
ok((await activate("frenz_trial_a1", at(0.5)))?.reason === "failed", "a failed attempt cannot be activated afterwards");
ok((await begin(A, "frenz_trial_a4", at(1)))?.ok === true, "another attempt");
ok((await activate("frenz_trial_a4", at(1.1), { channel: "bank" }))?.reason === "not_reusable", "a bank / transfer payment never activates (card only)");
// an open attempt older than 30 minutes no longer locks the account
ok((await begin(A, "frenz_trial_a5", at(2)))?.ok === true, "attempt a5");
ok((await begin(A, "frenz_trial_a6", at(2.6)))?.ok === true && (await trial("frenz_trial_a5")).status === "abandoned", "an attempt older than 30 minutes is abandoned, never a permanent lock");
ok((await sub(A)) === undefined && (await consumed(A)) === 0, "after all of that: no plan row, no trial consumed");

// ── 2. a verified, reusable card activates exactly once ──
const r6 = await activate("frenz_trial_a6", at(3));
const a6 = await trial("frenz_trial_a6");
ok(r6?.ok === true && a6.status === "active" && a6.consumed_at !== null, "a matching, reusable card payment activates the trial");
ok(iso(a6.consented_charge_at) === at(3 + 3 * DAY) && iso(a6.ends_at) === at(3 + 3 * DAY), "it ends, and the member consented to be charged, 3 days after the start");
const sA = await sub(A);
ok(sA?.provider === "paystack_trial" && sA.status === "trialing" && sA.plan === "pro" && iso(sA.current_period_end) === at(3 + 3 * DAY) && sA.cancel_at_period_end === false, "the plan row is a date-bound trial");
ok((await role(A)) === "pro", "the member's role is pro");
ok((await activate("frenz_trial_a6", at(3.2)))?.already === true, "the same verified payment again is idempotent (webhook + return page)");
// the abandoned a5 is later paid after all (a late webhook): refused, never a second trial
ok((await activate("frenz_trial_a5", at(4), { txn: 777 }))?.reason === "already_used", "a second paid attempt is refused, not activated");
ok((await trial("frenz_trial_a5")).status === "refused" && (await consumed(A)) === 1, "exactly one trial consumed")
ok((await begin(A, "frenz_trial_a7", at(5)))?.reason === "already_used", "a member who used the trial cannot start another attempt");
// the database itself refuses a second consumed trial, whatever a function does
let blocked = false;
try {
  await db.query("insert into public.pro_trials (user_id, reference, status, fee_minor, fee_currency, fee_shown_minor, fee_shown_currency, ngn_per_usd, duration_days_at_start, started_at, consented_charge_at, ends_at, authorization_code, consumed_at) values ($1, 'x2', 'active', 1, 'NGN', 1, 'USD', 1, 3, now(), now(), now(), 'a', now())", [A]);
} catch { blocked = true; }
ok(blocked, "the unique index refuses a second consumed trial for one account (concurrency backstop)");

// ── 3. another provider's live plan is never overwritten ──
const W = await member();
await db.query("insert into public.subscriptions (user_id, plan, status, provider, current_period_end, cancel_at_period_end) values ($1, 'pro', 'active', 'wallet', $2::timestamptz, true)", [W, at(20 * DAY)]);
ok((await begin(W, "frenz_trial_w1", at(0)))?.reason === "has_plan", "a member on a live plan cannot start a trial");
await db.query("update public.subscriptions set current_period_end = $2::timestamptz where user_id = $1", [W, at(-1)]);
ok((await begin(W, "frenz_trial_w2", at(0)))?.ok === true, "once the wallet plan ended, a trial attempt can start");
await db.query("update public.subscriptions set current_period_end = $2::timestamptz where user_id = $1", [W, at(30 * DAY)]); // renewed meanwhile
ok((await activate("frenz_trial_w2", at(1)))?.reason === "has_plan", "a plan bought meanwhile wins: the paid attempt is refused (fee kept, D5)");
const sW = await sub(W);
ok(sW.provider === "wallet" && iso(sW.current_period_end) === at(30 * DAY) && (await consumed(W)) === 0, "the wallet plan is untouched and the trial not consumed");
const M = await member();
await db.query("insert into public.subscriptions (user_id, plan, status, provider) values ($1, 'business', 'active', 'manual')", [M]);
ok((await begin(M, "frenz_trial_m1", at(0)))?.reason === "has_plan", "a manual grant with no end date counts as a live plan");
const X = await member();
await db.query("insert into public.subscriptions (user_id, plan, status, provider, current_period_end) values ($1, 'pro', 'active', 'some_future_rail', $2::timestamptz)", [X, at(-100)]);
ok((await begin(X, "frenz_trial_x1", at(0)))?.reason === "has_plan", "a row from a provider the trial does not know is never overwritten");

// ── 4. cancel keeps Pro to the end and blocks conversion ──
const C = await member();
await begin(C, "frenz_trial_c1", at(0));
await activate("frenz_trial_c1", at(0));
const cancel = await rpc("select cancel_pro_trial($1, $2::timestamptz)", [C, at(DAY)]);
const sC = await sub(C);
ok(cancel?.ok === true && sC.status === "trialing" && sC.plan === "pro" && sC.cancel_at_period_end === true && iso(sC.current_period_end) === at(3 * DAY), "cancelling keeps Pro to the trial end and marks it to end");
ok((await rpc("select cancel_pro_trial($1, $2::timestamptz)", [C, at(DAY + 1)]))?.already === true, "cancelling twice is harmless");
ok((await rpc("select claim_trial_conversion($1, $2::timestamptz)", [(await trial("frenz_trial_c1")).id, at(4 * DAY)]))?.ok !== true, "a cancelled trial can never be claimed for a charge");
ok((await rpc("select cancel_pro_trial($1, $2::timestamptz)", [W, at(0)]))?.reason === "no_trial", "a member without a trial cancels nothing (and nobody can cancel another member's)");
ok((await begin(C, "frenz_trial_c2", at(5 * DAY)))?.reason === "already_used", "a cancelled trial cannot be restarted");

// ── 5. conversion: never before the end, never twice, never against a cancel ──
const V = await member();
await begin(V, "frenz_trial_v1", at(0));
await activate("frenz_trial_v1", at(0));
const vId = (await trial("frenz_trial_v1")).id;
ok((await rpc("select claim_trial_conversion($1, $2::timestamptz)", [vId, at(2 * DAY)]))?.reason === "not_due", "conversion is never claimed before the trial ends");
const claim = await rpc("select claim_trial_conversion($1, $2::timestamptz)", [vId, at(3 * DAY)]);
ok(claim?.ok === true && /^frenz_trialconv_[0-9a-f]{32}$/.test(claim.reference), "a due trial is claimed with ONE stable conversion reference");
ok((await rpc("select claim_trial_conversion($1, $2::timestamptz)", [vId, at(3 * DAY + 1)]))?.ok !== true, "a second claim loses (never two charges)");
ok((await rpc("select cancel_pro_trial($1, $2::timestamptz)", [V, at(3 * DAY + 1)]))?.reason === "converting", "a cancel after the claim cannot win the same race");
const fin = await rpc("select finish_trial_conversion($1, 'success', 150000, 'ngn', $2::timestamptz, $3::timestamptz, null, $2::timestamptz)", [vId, at(3 * DAY + 1), at(33 * DAY + 1)]);
const sV = await sub(V);
ok(fin?.ok === true && sV.provider === "paystack" && sV.status === "active" && iso(sV.current_period_end) === at(33 * DAY + 1), "a successful conversion makes an ordinary Paystack Pro row");
ok((await rpc("select finish_trial_conversion($1, 'success', 150000, 'ngn', $2::timestamptz, $3::timestamptz, null, $2::timestamptz)", [vId, at(3 * DAY + 2), at(33 * DAY + 2)]))?.already === true, "finishing twice is idempotent");
// a failed conversion ends access at the end, with no grace
const F = await member();
await begin(F, "frenz_trial_f1", at(0));
await activate("frenz_trial_f1", at(0));
const fId = (await trial("frenz_trial_f1")).id;
await rpc("select claim_trial_conversion($1, $2::timestamptz)", [fId, at(3 * DAY)]);
const ff = await rpc("select finish_trial_conversion($1, 'action_required', null, null, null, null, 'send_otp', $2::timestamptz)", [fId, at(3 * DAY)]);
ok(ff?.status === "action_required" && (await sub(F)).cancel_at_period_end === true, "an OTP / 3DS conversion is action_required and the trial gets no grace");

// ── 6. duration changes (D1) ──
const D = await member();
await begin(D, "frenz_trial_d1", at(0));
await activate("frenz_trial_d1", at(0));
const dEnd = async () => iso((await trial("frenz_trial_d1")).ends_at);
await rpc("select set_pro_trial_duration(5, $1::timestamptz)", [at(2 * DAY)]);
ok((await dEnd()) === at(5 * DAY) && iso((await sub(D)).current_period_end) === at(5 * DAY), "2 days in, 3 -> 5 days: ends 5 days after the ORIGINAL start, the plan row follows");
await rpc("select set_pro_trial_duration(1, $1::timestamptz)", [at(2 * DAY + 1)]);
// D1: max(start + 1 day, consented day 3, change day 2 + 1 h + 24 h) = day 3 + 1 h
ok((await dEnd()) === at(3 * DAY + 1), "shortening to 1 day never ends before the consented charge date, nor within 24 h of the change");
ok(iso((await trial("frenz_trial_d1")).consented_charge_at) === at(3 * DAY), "the consented date is preserved permanently");
const E = await member();
await begin(E, "frenz_trial_e1", at(0));
await activate("frenz_trial_e1", at(0));
await rpc("select set_pro_trial_duration(1, $1::timestamptz)", [at(3 * DAY - 2)]);
ok(iso((await trial("frenz_trial_e1")).ends_at) === at(3 * DAY - 2 + DAY), "a change 2 h before the end: the end is never sooner than the change + 24 h");
const before = iso((await trial("frenz_trial_v1")).ends_at);
await rpc("select set_pro_trial_duration(10, $1::timestamptz)", [at(40 * DAY)]);
ok(iso((await trial("frenz_trial_v1")).ends_at) === before, "a converted trial is never re-dated");

// ── 7. expiry ends trial rows only ──
const n = await rpc("select expire_pro_trials(100, $1::timestamptz)", [at(60 * DAY)]);
ok(Number(n) >= 2, "the sweep expires the cancelled and never-converted trials");
const sCx = await sub(C);
ok(sCx.status === "canceled" && sCx.plan === "free" && (await role(C)) === "user", "an ended cancelled trial loses Pro and the role goes back");
ok((await sub(V)).provider === "paystack" && (await sub(V)).status === "active", "a converted member's paid plan is never touched by the expiry");
ok((await sub(W)).provider === "wallet" && (await sub(M)).provider === "manual", "wallet and manual plans are never touched");
// Phase 4C.1: the sweep is scheduled every 10 minutes, so a repeat (or an overlapping) run must change nothing
const snap = async () => JSON.stringify((await rpc("select json_agg(t order by id) j from (select id, status, failure_reason from pro_trials) t")) ?? null);
const s1 = await snap();
const n2 = await rpc("select expire_pro_trials(100, $1::timestamptz)", [at(60 * DAY)]);
ok(Number(n2) === 0 && (await snap()) === s1, "a second sweep run at the same moment is a no-op (idempotent)");
const G = await member();
await begin(G, "frenz_trial_g1", at(70 * DAY));
await activate("frenz_trial_g1", at(70 * DAY));
await rpc("select expire_pro_trials(100, $1::timestamptz)", [at(73 * DAY + 1)]);
ok((await trial("frenz_trial_g1")).status === "active" && (await role(G)) === "pro", "an active trial inside its 6 h conversion grace is left alone");
await rpc("select expire_pro_trials(100, $1::timestamptz)", [at(73 * DAY + 7)]);
ok((await trial("frenz_trial_g1")).status === "expired" && (await role(G)) === "user", "after the grace it is expired and the role label goes back");

// ── 8. service role only ──
const priv = await one(`select
  has_table_privilege('authenticated', 'public.pro_trials', 'select') a, has_table_privilege('anon', 'public.pro_trials', 'select') b,
  has_table_privilege('service_role', 'public.pro_trials', 'select') c,
  has_function_privilege('authenticated', 'public.cancel_pro_trial(uuid, timestamptz)', 'execute') d,
  has_function_privilege('anon', 'public.activate_pro_trial(text, bigint, bigint, text, text, boolean, text, text, text, text, text, text, text, integer, timestamptz)', 'execute') e,
  has_function_privilege('service_role', 'public.activate_pro_trial(text, bigint, bigint, text, text, boolean, text, text, text, text, text, text, text, integer, timestamptz)', 'execute') f`);
ok(priv && !priv.a && !priv.b && priv.c, "the table is readable by the service role only");
ok(priv && !priv.d && !priv.e && priv.f, "the functions run for the service role only");
const rls = await one("select relrowsecurity r from pg_class where oid = 'public.pro_trials'::regclass");
const pol = Number((await one("select count(*) n from pg_policies where tablename = 'pro_trials'")).n);
ok(rls.r === true && pol === 0, "RLS is on with no policies");
let denied = false;
try {
  await db.exec("set role authenticated");
  await db.query("select authorization_code from public.pro_trials");
} catch { denied = true; } finally { await db.exec("reset role"); }
ok(denied, "a signed-in member's query for authorization codes is refused");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
