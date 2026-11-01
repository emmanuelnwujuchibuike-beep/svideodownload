// PGlite harness for 0317 + 0318 — the Exclusive affiliate programme (2026-11-01).
// Copy this file to %TEMP% (where @electric-sql/pglite is installed), then run it there:
//   node 0318_exclusive_affiliate.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Applies the REAL SUB money migrations (the sub_financial_invariants list + 0277 + 0316), then 0317 and 0318 TWICE
// (re-runnable), and drives the real settle_sub_purchase / reverse_sub_purchase / restore_disputed_sub_purchase /
// request_sub_withdrawal / resolve_withdrawal with the affiliate trigger on. Sections follow the owner's verification
// list (2026-11-01):
//   0 application workflow       1 third-party opt-in + creator links   2 own-profile links
//   3 non-creator SUB withdrawal 4 last click + permanent pair          5 first purchase only (+ bundles, + admin switch)
//   6 14-day release             7 refund / dispute / debt              8 no AI affiliate regression
//   9 no duplicate commission (single connection — the multi-connection race is xaff_concurrency.pg.mjs)
//   plus: the existing SUB money is unchanged (creator invariants after every step), a failing commission never fails a
//   payment (the retry queue finishes it), grants.
//
// Mutants (each must FAIL at least one check):
//   trigger-off      the sub_purchases trigger is dropped                        -> no commission at all
//   dup              no unique index on purchase_id and no duplicate checks      -> a retried step pays twice
//   steal            the attribution upsert ignores 'converted'                  -> a later click steals the pair
//   renewals         on_paid ignores subsequentPurchases                         -> a renewal earns by default
//   expired          on_paid ignores the 30-day window                           -> an expired click earns
//   no-hold          the sweep ignores release_at                                -> released before 14 days
//   no-clawback      a reversal of a paid commission leaves the balance          -> affiliate keeps reversed money
//   as-earnings      a credited commission is also added to lifetime_cents       -> creator earnings figures change
//   opt-in-ignored   record_click ignores the creator's opt-in                   -> links for creators who said no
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
create table public.profiles (id uuid primary key, handle text, is_suspended boolean not null default false, created_at timestamptz not null default now() - interval '400 days');
create table public.notifications (id bigint generated always as identity primary key, user_id uuid, actor_id uuid, type text, data jsonb, post_id uuid, created_at timestamptz default now());
create table public.reward_profiles (user_id uuid primary key, qualification_status text, qualified_at timestamptz, restricted boolean default false, qualification_reviewed_by uuid);
create table public.withdrawal_requests (id uuid primary key default gen_random_uuid(), user_id uuid, credits integer not null default 0, amount_usd_cents integer not null default 0, rate_snapshot jsonb, status text, payout_method text, payout_details jsonb, review_note text, reviewed_by uuid, payout_reference text, created_at timestamptz default now(), updated_at timestamptz default now(), completed_at timestamptz);
create table public.reports (id uuid primary key default gen_random_uuid(), reporter_id uuid, target_type text not null, target_id uuid not null, reason text not null, note text, status text not null default 'open', created_at timestamptz not null default now(),
  constraint reports_target_chk check (target_type in ('post','comment','user')), constraint reports_status_chk check (status in ('open','actioned','dismissed')));
create table public.creator_notification_prefs (viewer_id uuid, target_id uuid);
-- the AI wallet and the AI affiliate programme, so we can prove the Exclusive programme never moves them
create table public.ai_product_balances (user_id uuid, product text, balance_cents bigint not null default 0, withdrawable_cents bigint not null default 0, updated_at timestamptz default now(), primary key (user_id, product));
create table public.ai_product_ledger (id bigint generated always as identity primary key, user_id uuid, product text, kind text, status text, delta_cents bigint, balance_after_cents bigint, currency text, reference text, note text, credit_class text, withdrawable_part bigint, metadata jsonb, updated_at timestamptz default now());
create table public.affiliate_accounts (user_id uuid primary key, status text, rate_bp integer, updated_at timestamptz default now());
create table public.affiliate_commissions (id bigint generated always as identity primary key, affiliate_id uuid, referred_user_id uuid, purpose text, status text, amount_minor bigint, rate_bp integer, reference text unique);
create table public.referral_attributions (user_id uuid primary key, inviter_id uuid, created_at timestamptz default now());
create table public.settings (key text primary key, value jsonb);`;
const split = (sql) => { const out = []; let cur = ""; let inD = false; let inQ = false;
  for (let i = 0; i < sql.length; i++) {
    if (!inQ && sql.startsWith("$$", i)) { inD = !inD; cur += "$$"; i++; continue; }
    if (!inD && sql[i] === "'") inQ = !inQ;
    if (!inD && !inQ && sql.startsWith("--", i)) { const nl = sql.indexOf("\n", i); i = nl < 0 ? sql.length : nl; cur += "\n"; continue; }
    if (sql[i] === ";" && !inD && !inQ) { if (cur.trim()) out.push(cur); cur = ""; } else cur += sql[i]; }
  if (cur.trim()) out.push(cur); return out; };
const run = async (db, sql, label = "") => { for (const s of split(sql)) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR", label, e.message, "\n", s.slice(0, 400)); process.exit(2); } } };

// a crash (e.g. a mutant that removes the commission entirely) is a failure, reported like one
process.on("uncaughtException", (e) => { console.log(`FAIL: crashed — ${e.message}

CRASHED${MUTANT ? ` (mutant ${MUTANT})` : ""}`); process.exit(1); });
const db = new PGlite();
await run(db, stub, "stub");
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 80) g`);
await db.exec(`insert into public.profiles (id, handle) select id, 'user' || right(id::text, 4) from auth.users`);
await db.exec(`insert into public.settings (key, value) values ('landing', '{"frenzRewards":{"sub":{"holdWorkingHours":0}}}')`);
for (const f of ["0227_sub_monetization.sql", "0231_sub_promo_dismiss.sql", "0237_sub_post_thumbs.sql", "0239_private_post_interactions.sql", "0247_sub_settlement_hardening.sql", "0250_sub_membership_lifecycle.sql", "0254_payout_reversal_dispute_restore.sql", "0256_withdrawal_rejection_settles_debt.sql", "0258_withdrawal_flat_fee.sql", "0277_sub_bundles_promotions.sql", "0316_sub_working_hours_hold.sql"]) await run(db, readFileSync(`${dir}/${f}`, "utf8"), f);
const m0317 = readFileSync(`${dir}/0317_exclusive_affiliates.sql`, "utf8");
const m0318 = readFileSync(`${dir}/0318_exclusive_affiliate_functions.sql`, "utf8");
await run(db, m0317, "0317");
await run(db, m0318, "0318");
await run(db, m0317, "0317 again");
await run(db, m0318, "0318 again");

const fnBody = async (name) => (await db.query(`select pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [name])).rows[0].d;
const mutate = async (name, from, to, label) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant ${label} did not apply`); await db.exec(m); };
if (MUTANT === "trigger-off") await db.exec("drop trigger sub_purchases_exclusive_affiliate on public.sub_purchases");
else if (MUTANT === "dup") {
  await db.exec("drop index public.exclusive_affiliate_commissions_purchase_uidx");
  await mutate("xaff_on_purchase_paid", "if exists (select 1 from public.exclusive_affiliate_commissions where purchase_id = v_p.id) then", "if false then", "dup");
  await mutate("xaff_on_purchase_paid", "on conflict (purchase_id) do nothing", "", "dup");
} else if (MUTANT === "steal") await mutate("xaff_attribute", "where public.exclusive_affiliate_attributions.status = 'open'\n     and", "where", "steal");
else if (MUTANT === "renewals") await mutate("xaff_on_purchase_paid", "if not (v_cfg ->> 'subsequentPurchases')::boolean then", "if false then", "renewals");
else if (MUTANT === "expired") await mutate("xaff_on_purchase_paid", "if v_p.created_at > v_at.expires_at then", "if false then", "expired");
else if (MUTANT === "no-hold") await mutate("xaff_release", "where status = 'pending' and release_at <= now() and", "where status = 'pending' and", "no-hold");
else if (MUTANT === "no-clawback") await mutate("xaff_on_purchase_reversed", "set available_cents = available_cents - v_take, debt_cents = debt_cents + (v_amt - v_take), updated_at = now()", "set updated_at = now()", "no-clawback");
else if (MUTANT === "as-earnings") await mutate("xaff_release", "set available_cents = available_cents + v_c.commission_cents - v_pay, debt_cents = debt_cents - v_pay, updated_at = now()", "set available_cents = available_cents + v_c.commission_cents - v_pay, debt_cents = debt_cents - v_pay, lifetime_cents = lifetime_cents + v_c.commission_cents, updated_at = now()", "as-earnings");
else if (MUTANT === "opt-in-ignored") await mutate("xaff_record_click", "if v_kind = 'creator' and not exists", "if false and not exists", "opt-in-ignored");
else if (MUTANT) throw new Error(`unknown mutant ${MUTANT}`);

const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const call = async (s, p) => (await one(s, p)).r;
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const throws = async (s, p) => { try { await db.query(s, p); return false; } catch { return true; } };

// ── people ──
const ADMIN = U(1);
const A1 = U(2); // affiliate who is ALSO an Exclusive creator (own-profile link)
const A2 = U(3); // affiliate with NO Exclusive page (non-creator)
const A3 = U(4); // a second affiliate
const C = U(5); // a creator who opts in to affiliate promotion
const C2 = U(6); // a creator who does not
const S = (n) => U(20 + n); // subscribers

// ── helpers over the REAL functions ──
let refN = 0;
const purchase = async (creator, sub, { price = 1000, months = 1 } = {}) => {
  const ref = `frenz_sub_x${++refN}`;
  const fee = Math.floor((price * 1000) / 10000);
  await db.query(`insert into sub_purchases (creator_id, subscriber_id, price_cents, fee_cents, total_cents, fee_bp, charged_currency, charged_minor, reference, hold_days, months) values ($1, $2, $3, $4, $5, 1000, 'NGN', 165000, $6, 0, $7)`, [creator, sub, price, fee, price + fee, ref, months]);
  return ref;
};
const settle = (ref) => call("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [ref]);
const reverse = (ref, status) => call("select reverse_sub_purchase($1, $2, null, 'test') as r", [ref, status]);
const restore = (ref) => call("select restore_disputed_sub_purchase($1, $2, 'won') as r", [ref, ADMIN]);
let key = 0;
// the existing function with today's fees: 10% (1000 bp) off the amount and a $0.20 flat fee on top; minimum $1 here
const withdraw = (user, gross) => call("select request_sub_withdrawal($1, $2, 1000, 100, 'paystack', '{}'::jsonb, '{}'::jsonb, $3, false, 20) as r", [user, gross, `k-${++key}`]);
const resolve = (id, status) => call("select resolve_withdrawal($1::uuid, $2, null, 'test', null) as r", [id, status]);
const payOut = async (id) => { await resolve(id, "approved"); await resolve(id, "processing"); return resolve(id, "completed"); };
const apply = (u) => call("select xaff_apply($1, 'Instagram and WhatsApp', '5k', 'I promote creators') as r", [u]);
const decide = (u, action, reason = null) => call("select xaff_admin_decide($1, $2, $3, $4, null) as r", [u, action, ADMIN, reason]);
const codeOf = async (u) => (await one("select code from exclusive_affiliates where user_id = $1", [u])).code;
const click = async (code, creator, visitor) => call("select xaff_record_click($1, $2, $3) as r", [code, creator, visitor]);
const attribute = (sub, clickId) => call("select xaff_attribute($1, $2) as r", [sub, clickId]);
const sweep = (aff = null) => call("select xaff_release($1, 200) as r", [aff]);
const optIn = (creator, on = true) => db.query("insert into exclusive_affiliate_creator_optins (creator_id, opted_in) values ($1, $2) on conflict (creator_id) do update set opted_in = excluded.opted_in", [creator, on]);
// the test settles many referrals within one hour: the burst review (default 5 an hour) is exercised on its own below
const setCfg = (cfg) => db.query(`update settings set value = jsonb_set(value, '{frenzRewards,exclusiveAffiliate}', $1::jsonb) where key = 'landing'`, [JSON.stringify({ burstPerHour: 1000, ...cfg })]);
const commissionOf = (ref) => one("select c.* from exclusive_affiliate_commissions c join sub_purchases p on p.id = c.purchase_id where p.reference = $1", [ref]);
const commissions = async (ref) => Number((await one("select count(*)::int n from exclusive_affiliate_commissions c join sub_purchases p on p.id = c.purchase_id where p.reference = $1", [ref])).n);
const attr = (sub, creator) => one("select * from exclusive_affiliate_attributions where subscriber_id = $1 and creator_id = $2", [sub, creator]);
const bal = (u) => one("select pending_cents::int p, available_cents::int a, held_cents::int h, debt_cents::int d, lifetime_cents::int l, withdrawn_cents::int w from sub_balances where creator_id = $1", [u]);
const matureAll = () => db.query("update exclusive_affiliate_commissions set release_at = now() - interval '1 second' where status = 'pending'");

/** The EXISTING creator invariants (sub_financial_invariants) — unchanged by the programme. */
const creatorInvariants = async (c, label) => {
  const b = await bal(c);
  if (!b) return;
  const paid = (await one("select coalesce(sum(price_cents), 0)::int s from sub_purchases where creator_id = $1 and status = 'paid'", [c])).s;
  const ledger = (await one("select coalesce(sum(amount_cents) filter (where kind in ('earning', 'clawback', 'dispute_restore')), 0)::int s from sub_ledger where creator_id = $1", [c])).s;
  const aff = (await one("select coalesce(sum(amount_cents) filter (where kind in ('affiliate_commission', 'affiliate_reversal')), 0)::int s from sub_ledger where creator_id = $1", [c])).s;
  const open = (await one("select coalesce(sum(gross_cents), 0)::int s from withdrawal_requests where user_id = $1 and source = 'sub' and status in ('pending', 'reviewing', 'approved', 'processing')", [c])).s;
  const done = (await one("select coalesce(sum(gross_cents), 0)::int s from withdrawal_requests where user_id = $1 and source = 'sub' and status = 'completed'", [c])).s;
  const bad = [];
  if (b.p < 0 || b.a < 0 || b.h < 0 || b.d < 0) bad.push("a negative balance field");
  // the affiliate-extended form: commissions are money in the balance, never subscription earnings
  if (b.p + b.a + b.h + b.w - b.d !== b.l + aff) bad.push(`pending+available+held+withdrawn-debt (${b.p + b.a + b.h + b.w - b.d}) != lifetime + affiliate ledger (${b.l} + ${aff})`);
  if (b.l !== paid) bad.push(`lifetime ${b.l} != paid purchases ${paid} (subscription earnings changed)`);
  if (ledger !== b.l) bad.push(`ledger earnings+clawbacks ${ledger} != lifetime ${b.l}`);
  if (b.h !== open) bad.push(`held ${b.h} != open withdrawals ${open}`);
  if (b.w !== done) bad.push(`withdrawn ${b.w} != completed withdrawals ${done}`);
  ok(!bad.length, `money invariants hold for ${label}${bad.length ? " — " + bad.join("; ") : ""}`);
};
/** The SUB purchase columns are exactly what checkout wrote: price, buyer fee, total. */
const purchaseUntouched = async (ref, price, label) => {
  const p = await one("select price_cents::int pr, fee_cents::int fe, total_cents::int t, fee_bp::int bp from sub_purchases where reference = $1", [ref]);
  ok(p.pr === price && p.fe === Math.floor((price * 1000) / 10000) && p.t === p.pr + p.fe && p.bp === 1000, `${label}: price ${p.pr}, buyer fee ${p.fe}, total ${p.t} unchanged`);
};

// AI programme fixtures, snapshotted now and compared at the end (8)
await db.exec(`insert into ai_product_balances (user_id, product, balance_cents, withdrawable_cents) values ('${A1}', 'character_replace', 5000, 2000), ('${A2}', 'character_replace', 700, 0)`);
await db.exec(`insert into affiliate_accounts (user_id, status, rate_bp) values ('${A1}', 'approved', 1000), ('${A2}', 'approved', 1000)`);
await db.exec(`insert into affiliate_commissions (affiliate_id, referred_user_id, purpose, status, amount_minor, rate_bp, reference) values ('${A1}', '${S(1)}', 'ai_spend', 'granted', 500, 1000, 'spend:1')`);
await db.exec(`insert into referral_attributions (user_id, inviter_id) values ('${S(1)}', '${A1}'), ('${S(2)}', '${A2}')`);
const aiSnapshot = async () => JSON.stringify([await q("select * from ai_product_balances order by user_id, product"), await q("select count(*)::int n from ai_product_ledger"), await q("select * from affiliate_accounts order by user_id"), await q("select id, affiliate_id, referred_user_id, purpose, status, amount_minor, rate_bp, reference from affiliate_commissions order by id"), await q("select user_id, inviter_id from referral_attributions order by user_id")]);
const aiBefore = await aiSnapshot();
await setCfg({});

// ═══ 0 · application workflow ═══
ok((await click("abcdefgh", null, null)).reason === "inactive", "0. an unknown code tracks nothing");
const ap1 = await apply(A2);
ok(ap1.ok && ap1.status === "pending", "0. anyone may apply (no follower minimum): pending");
ok((await apply(A2)).reason === "pending", "0. a second application while one is pending is refused");
ok((await decide(A2, "reject")).reason === "reason_required", "0. a rejection needs a reason");
ok((await decide(A2, "reject", "Tell us where you promote")).status === "rejected", "0. an admin rejects with a reason");
ok((await one("select rejection_reason r from exclusive_affiliates where user_id = $1", [A2])).r === "Tell us where you promote", "0. the member can read the rejection reason");
const re = await apply(A2);
ok(re.ok && re.reapplied && (await one("select applications::int n, rejection_reason from exclusive_affiliates where user_id = $1", [A2])).n === 2, "0. a rejected member may re-apply")
ok((await codeOf(A2)) === null, "0. no referral code before approval");
const ap = await decide(A2, "approve");
ok(ap.ok && /^[a-hj-km-np-z2-9]{8}$/.test(ap.code ?? ""), `0. approval issues a code (${ap.code})`);
const CODE2 = await codeOf(A2);
ok(await throws("update exclusive_affiliates set code = 'zzzzzzzz' where user_id = $1", [A2]), "0. the code is immutable once issued");
ok((await decide(A2, "approve")).duplicate === true && (await codeOf(A2)) === CODE2, "0. approving again changes nothing");
for (const u of [A1, A3]) { await apply(u); await decide(u, "approve"); }
const CODE1 = await codeOf(A1);
const CODE3 = await codeOf(A3);
ok(new Set([CODE1, CODE2, CODE3]).size === 3, "0. codes are unique");
await apply(U(7));
ok((await click("zzzzzzzz", null, null)).reason === "inactive" && (await codeOf(U(7))) === null, "0. a pending applicant has no link to track");
await db.query("update profiles set is_suspended = true where id = $1", [U(8)]);
ok((await apply(U(8))).reason === "suspended_account", "0. a suspended account cannot apply");
ok((await decide(A3, "suspend")).reason === "reason_required", "0. a suspension needs a reason");
ok((await decide(A3, "suspend", "Spam")).status === "suspended", "0. an admin suspends");
ok((await click(CODE3, null, null)).reason === "inactive", "0. a suspended affiliate's link tracks nothing");
ok((await decide(A3, "reactivate")).status === "approved" && (await codeOf(A3)) === CODE3, "0. reactivated, same code");

// ═══ 1 · third-party creator opt-in + creator-specific links ═══
const nope = await click(CODE2, C2, null);
ok(nope.reason === "creator_not_opted_in", "1. a creator who has not opted in can't be promoted by another affiliate");
await optIn(C, true);
const k1 = await click(CODE2, C, null);
ok(k1.ok && k1.link_kind === "creator" && k1.creator_id === C && k1.affiliate_id === A2, "1. an opted-in creator's link records the affiliate AND the referred creator");
const at1 = await attribute(S(1), k1.click_id);
ok(at1.ok && at1.changed, "1. anonymous click -> registered member: attributed after sign-in");
const p1 = await purchase(C, S(1));
const s1 = await settle(p1);
ok(s1.ok && !s1.duplicate, "1. the subscription settles exactly as before");
const c1 = await commissionOf(p1);
ok(c1 && c1.affiliate_id === A2 && c1.creator_id === C && c1.subscriber_id === S(1) && c1.link_kind === "creator" && c1.status === "pending", "1. one pending commission: affiliate A2, creator C, subscriber S1");
ok(c1 && Number(c1.commission_cents) === 100 && c1.basis === "price" && c1.rate_bp === 1000 && Number(c1.base_cents) === 1000 && c1.currency === "USD", "1. D3: 10% of price_cents (1000) = 100 cents")
ok(c1 && Number(c1.buyer_fee_cents) === 100 && Number(c1.commission_cents) === Number(c1.buyer_fee_cents), "1. D3 acknowledged: at today's 10% buyer fee the default commission equals the buyer fee");
await purchaseUntouched(p1, 1000, "1");
ok((await bal(C)).l === 1000 && (await bal(C)).a === 1000, "1. the creator earns the full price (1000), nothing deducted");
await creatorInvariants(C, "the referred creator");
await optIn(C, false);
const k1b = await click(CODE2, C, S(2));
ok(k1b.reason === "creator_not_opted_in", "1. after the creator opts out, new links for them track nothing");
await optIn(C, true);

// ═══ 2 · own-profile links ═══
const k2 = await click(CODE1, null, null);
ok(k2.ok && k2.link_kind === "own" && k2.creator_id === A1, "2. the permanent link with no creator is the affiliate's OWN Exclusive");
await attribute(S(2), k2.click_id);
const p2 = await purchase(A1, S(2));
await settle(p2);
const c2 = await commissionOf(p2);
ok(c2 && c2.affiliate_id === A1 && c2.creator_id === A1 && c2.link_kind === "own" && Number(c2.commission_cents) === 100, "2. own-profile referral: a commission on top of the creator's own earning");
ok((await bal(A1)).l === 1000, "2. the creator-affiliate's subscription earnings stay the price (1000)");
await creatorInvariants(A1, "the creator-affiliate");
ok((await click(CODE1, null, A1)).self === true && Number((await one("select count(*)::int n from exclusive_affiliate_clicks where affiliate_id = $1", [A1])).n) === 1, "2. an affiliate's own click is not counted");

// ═══ 6 · the 14-day hold (before section 3, which needs released money) ═══
ok(Math.abs(new Date(c1.release_at).getTime() - (new Date((await one("select paid_at from sub_purchases where reference = $1", [p1])).paid_at).getTime() + 14 * 86_400_000)) < 2000, "6. D4: release_at = paid + 14 calendar days");
const sw0 = await sweep();
ok(sw0.released === 0 && sw0.paid === 0 && (await commissionOf(p1)).status === "pending", "6. nothing is released inside the 14 days");
ok(!(await bal(A2)) || (await bal(A2)).a === 0, "6. the affiliate's balance is untouched while pending");
await db.query("update exclusive_affiliate_commissions set release_at = now() + interval '1 hour' where purchase_id = (select id from sub_purchases where reference = $1)", [p2]);
await db.query("update exclusive_affiliate_commissions set release_at = now() - interval '1 second' where purchase_id = (select id from sub_purchases where reference = $1)", [p1]);
const sw1 = await sweep();
ok(sw1.released === 1 && sw1.paid === 1, "6. after the hold: released to available and paid into the SUB balance");
const c1b = await commissionOf(p1);
ok(c1b.status === "paid" && c1b.available_at && c1b.paid_at && c1b.credit_seq === 1, "6. pending -> available -> paid, timestamps recorded");
ok((await bal(A2)).a === 100 && (await bal(A2)).l === 0, "6. A2's SUB balance: 100 available, lifetime (subscription earnings) still 0");
ok(Number((await one("select count(*)::int n from sub_ledger where creator_id = $1 and kind = 'affiliate_commission'", [A2])).n) === 1, "6. one 'affiliate_commission' ledger row");
ok((await commissionOf(p2)).status === "pending", "6. a commission still inside its hold stays pending");
ok((await sweep()).paid === 0, "6. a second sweep pays nothing twice");
await creatorInvariants(A2, "the non-creator affiliate after release");
// admin-configurable hold and the payout minimum
await setCfg({ holdDays: 3, payoutMinCents: 250 });
const k6 = await click(CODE2, C, S(6));
const p6 = await purchase(C, S(6));
await settle(p6);
const c6 = await commissionOf(p6);
ok(Math.round((new Date(c6.release_at).getTime() - Date.now()) / 86_400_000) === 3 && k6.ok, "6. the admin's holdDays (3) applies to new commissions");
await matureAll();
await db.query("update exclusive_affiliate_commissions set release_at = now() + interval '1 day' where purchase_id = (select id from sub_purchases where reference = $1)", [p2]);
await sweep();
ok((await commissionOf(p6)).status === "available" && (await bal(A2)).a === 100, "6. below the payout minimum (250): available, not yet paid in");
await setCfg({});

// ═══ 3 · a non-creator affiliate withdraws through the existing SUB withdrawal ═══
await sweep();
ok((await commissionOf(p6)).status === "paid" && (await bal(A2)).a === 200, "3. paid in once the minimum is gone: 200 available");
ok(!(await one("select 1 x from creator_membership_settings where creator_id = $1", [A2])), "3. A2 has no Exclusive page at all");
const tooMuch = await withdraw(A2, 190);
ok(tooMuch.ok === false && tooMuch.reason === "insufficient", "3. the existing flat fee still applies (190 + 20 > 200)");
const w1 = await withdraw(A2, 180);
ok(w1.ok === true && Number(w1.fee) === 18 + 20 && Number(w1.net) === 162, "3. the existing 10% withdrawal fee + $0.20 flat fee are charged unchanged (net 162)");
ok((await bal(A2)).a === 0 && (await bal(A2)).h === 200, "3. held by the existing withdrawal");
const done1 = await payOut(w1.id);
ok(done1.ok !== false && (await bal(A2)).w === 200 && (await bal(A2)).h === 0, "3. paid out by the existing resolve_withdrawal");
await creatorInvariants(A2, "the non-creator affiliate after a withdrawal");

// ═══ 4 · last click wins until the first purchase; then the pair is permanent ═══
await optIn(C, true);
const k4a = await click(CODE2, C, S(4));
const k4b = await click(CODE3, C, S(4));
ok(k4a.attribution?.changed && k4b.attribution?.changed && (await attr(S(4), C)).affiliate_id === A3, "4. last click wins while open (A2 then A3 -> A3)");
await db.query("update exclusive_affiliate_clicks set created_at = now() - interval '2 hours' where id = $1", [k4a.click_id]);
ok((await attribute(S(4), k4a.click_id)).changed === false && (await attr(S(4), C)).affiliate_id === A3, "4. an OLDER click replayed later does not win");
const p4 = await purchase(C, S(4));
await settle(p4);
ok((await commissionOf(p4)).affiliate_id === A3 && (await attr(S(4), C)).status === "converted", "4. the first purchase goes to the last click (A3) and converts the pair");
const k4c = await click(CODE2, C, S(4));
ok(k4c.attribution?.changed === false && k4c.attribution?.locked === true && (await attr(S(4), C)).affiliate_id === A3, "4. D5: a later click from another affiliate does NOT steal the pair");
await setCfg({ subsequentPurchases: true });
await db.query("update creator_memberships set period_end = now() + interval '1 day' where creator_id = $1 and member_id = $2", [C, S(4)]);
const p4r = await purchase(C, S(4));
await settle(p4r);
ok((await commissionOf(p4r))?.affiliate_id === A3 && (await commissionOf(p4r))?.purchase_kind === "subsequent", "4. with later purchases on, the renewal pays the ESTABLISHED affiliate (A3), not the newest click (A2)");
await setCfg({});
// a different creator is a different pair
const k4d = await click(CODE1, null, S(4));
ok(k4d.attribution?.changed === true && (await attr(S(4), A1)).affiliate_id === A1 && (await attr(S(4), C)).affiliate_id === A3, "4. the same subscriber can belong to different affiliates for different creators");
// expiry
const k4e = await click(CODE2, C, null);
await db.query("update exclusive_affiliate_clicks set created_at = now() - interval '31 days' where id = $1", [k4e.click_id]);
ok((await attribute(S(5), k4e.click_id)).reason === "expired", "4. a click older than 30 days attributes nothing");
const k4f = await click(CODE2, C, S(5));
await db.query("update exclusive_affiliate_attributions set first_click_at = now() - interval '40 days', last_click_at = now() - interval '40 days', expires_at = now() - interval '10 days' where subscriber_id = $1 and creator_id = $2", [S(5), C]);
const p5 = await purchase(C, S(5));
await settle(p5);
ok(k4f.ok && (await commissions(p5)) === 0 && (await attr(S(5), C)).status === "open", "4. an attribution that expired before checkout earns nothing");
// self-referral
const k4g = await click(CODE2, C, null);
ok((await attribute(A2, k4g.click_id)).reason === "self_referral", "4. self-referral is refused");
ok((await attribute(C, k4g.click_id)).reason === "creator_self", "4. the creator can't be attributed to their own page");

// ═══ 5 · first purchase only ═══
// an existing subscriber who clicks a link later is not a referral
const p5a = await purchase(C2, S(7));
await settle(p5a);
await optIn(C2, true);
await click(CODE2, C2, S(7));
await db.query("update creator_memberships set period_end = now() + interval '1 day' where creator_id = $1 and member_id = $2", [C2, S(7)]);
const p5b = await purchase(C2, S(7));
await settle(p5b);
ok((await commissions(p5b)) === 0 && (await attr(S(7), C2)).status === "open", "5. an EXISTING subscriber clicking a link later earns nothing");
// the default: a renewal by a referred subscriber earns nothing
await click(CODE2, C2, S(8));
const p5c = await purchase(C2, S(8));
await settle(p5c);
ok((await commissions(p5c)) === 1, "5. the first purchase earns");
await db.query("update creator_memberships set period_end = now() + interval '1 day' where creator_id = $1 and member_id = $2", [C2, S(8)]);
const p5d = await purchase(C2, S(8));
await settle(p5d);
ok((await commissions(p5d)) === 0, "5. D7 default: a later purchase / renewal earns nothing");
// a bundle is one purchase
await click(CODE2, C2, S(9));
const p5e = await purchase(C2, S(9), { price: 2700, months: 3 });
await settle(p5e);
const c5e = await commissionOf(p5e);
ok((await commissions(p5e)) === 1 && Number(c5e.commission_cents) === 270 && c5e.months === 3, "5. a 3-month bundle is ONE purchase: one commission of 10% of its price (270)");
// the admin's alternative bases and a per-affiliate rate
await setCfg({ basis: "platform_fee", rateBp: 5000 });
await click(CODE2, C2, S(10));
const p5f = await purchase(C2, S(10), { price: 2000 });
await settle(p5f);
ok(Number((await commissionOf(p5f)).commission_cents) === 100 && (await commissionOf(p5f)).basis === "platform_fee", "5. basis platform_fee: 50% of the 200 buyer fee = 100");
await setCfg({ basis: "fixed", fixedCents: 75 });
await click(CODE2, C2, S(11));
const p5g = await purchase(C2, S(11));
await settle(p5g);
ok(Number((await commissionOf(p5g)).commission_cents) === 75 && (await commissionOf(p5g)).basis === "fixed", "5. basis fixed: 75 cents");
await setCfg({});
await call("select xaff_admin_set_terms($1, 2500, null, null, $2) as r", [A2, ADMIN]);
await click(CODE2, C2, S(12));
const p5h = await purchase(C2, S(12));
await settle(p5h);
ok(Number((await commissionOf(p5h)).commission_cents) === 250, "5. an affiliate's own rate (25%) overrides the default");
await call("select xaff_admin_set_terms($1, null, null, null, $2) as r", [A2, ADMIN]);
await setCfg({ minTransactionCents: 5000 });
await click(CODE2, C2, S(13));
const p5i = await purchase(C2, S(13));
await settle(p5i);
ok((await commissions(p5i)) === 0, "5. below the minimum eligible transaction: no commission");
await setCfg({ enabled: false });
await click(CODE2, C2, S(14));
ok((await click(CODE2, C2, null)).reason === "off", "5. programme off: links track nothing");
await setCfg({});
for (const c of [C, C2]) await creatorInvariants(c, `creator ${c.slice(-2)} after the first-purchase cases`);

// ═══ 7 · refund, dispute and debt ═══
// (a) a refund while still pending: reversed, no money moves, the pair reopens
await click(CODE2, C, S(15));
const p7a = await purchase(C, S(15));
await settle(p7a);
const r7a = await reverse(p7a, "refunded");
const c7a = await commissionOf(p7a);
ok(r7a.ok && c7a.status === "reversed" && c7a.reversal_reason === "refunded" && Number(c7a.clawed_cents) === 0 && Number(c7a.debt_cents) === 0, "7a. refund before release: commission reversed, nothing to claw back");
ok((await attr(S(15), C)).status === "open", "7a. a refunded first purchase reopens the pair (it was not a successful referral)");
ok((await reverse(p7a, "refunded")).duplicate === true && (await commissionOf(p7a)).status === "reversed", "7a. a redelivered refund changes nothing");
// (b) a refund after it was paid in: taken from available
await click(CODE2, C, S(16));
const p7b = await purchase(C, S(16));
await settle(p7b);
await matureAll();
await sweep();
ok((await commissionOf(p7b)).status === "paid" && (await bal(A2)).a >= 100, "7b. paid into the balance");
await reverse(p7b, "refunded");
const c7b = await commissionOf(p7b);
ok(c7b.status === "reversed" && Number(c7b.clawed_cents) === 100 && Number(c7b.debt_cents) === 0, "7b. refund after release: 100 taken back from available");
ok(Number((await one("select count(*)::int n from sub_ledger where creator_id = $1 and kind = 'affiliate_reversal'", [A2])).n) === 1, "7b. one 'affiliate_reversal' ledger row");
await creatorInvariants(A2, "the affiliate after a clawback");
await creatorInvariants(C, "the creator after the refund");
// (c) withdrawn, then a chargeback: debt through the existing mechanism, settled by the next money first
await click(CODE3, C, S(17));
const p7c = await purchase(C, S(17));
await settle(p7c);
await matureAll();
await sweep();
const b3 = await bal(A3);
// A3 withdraws everything (the existing withdrawal, paid out), so the chargeback must become debt
const wd3 = await withdraw(A3, b3.a - 20);
ok(wd3.ok === true && (await payOut(wd3.id)).ok !== false && (await bal(A3)).a === 0, `7c. A3 withdrew all ${b3.a} cents through the existing SUB withdrawal`);
await reverse(p7c, "disputed");
const c7c = await commissionOf(p7c);
ok(c7c.status === "reversed" && c7c.reversal_reason === "disputed" && Number(c7c.debt_cents) === 100 && (await bal(A3)).d === 100, "7c. a chargeback after the money left: 100 becomes SUB debt (existing mechanism)");
// the next commission settles the debt first
await click(CODE3, C, S(18));
const p7d = await purchase(C, S(18));
await settle(p7d);
await matureAll();
await sweep();
const b7d = await bal(A3);
ok(b7d.d === 0 && b7d.a === 0, "7c. the next commission (100) pays the debt first: debt 0, available 0");
await creatorInvariants(A3, "the affiliate after debt and repayment");
// (d) the dispute is won and restored: the commission comes back and is paid in again (a second credit)
const rs = await restore(p7c);
ok(rs.ok === true, "7d. the admin restores the won dispute (existing function)");
const c7e = await commissionOf(p7c);
ok(c7e.status === "pending" && (await attr(S(17), C)).status === "converted", "7d. the commission is pending again, the pair converted again");
await matureAll();
await sweep();
const c7f = await commissionOf(p7c);
ok(c7f.status === "paid" && c7f.credit_seq === 2 && (await bal(A3)).a === 100, "7d. paid in again (credit 2), 100 available");
await creatorInvariants(C, "the creator after dispute + restore");
// (e) an admin reversal of a paid commission (fraud): money back, the pair stays converted
await click(CODE2, C, S(19));
const p7g = await purchase(C, S(19));
await settle(p7g);
const cg = await commissionOf(p7g);
ok((await call("select xaff_admin_commission($1, 'cancel', $2, 'fraud') as r", [cg.id, ADMIN])).status === "cancelled", "7e. an admin cancels a pending commission");
ok((await reverse(p7g, "refunded")).ok && (await commissionOf(p7g)).status === "cancelled", "7e. a later refund leaves a cancelled commission alone");
await click(CODE2, C, S(20));
const p7h = await purchase(C, S(20));
await settle(p7h);
await matureAll();
await sweep();
const ch = await commissionOf(p7h);
const rev = await call("select xaff_admin_commission($1, 'reverse', $2, 'fraud') as r", [ch.id, ADMIN]);
ok(rev.ok && (await commissionOf(p7h)).reversal_reason === "admin" && (await attr(S(20), C)).status === "converted", "7e. an admin reversal takes the money back; the subscriber stays the affiliate's");
ok((await call("select xaff_admin_commission($1, 'reverse', $2, 'again') as r", [ch.id, ADMIN])).duplicate === true, "7e. reversing twice changes nothing");
await creatorInvariants(A2, "the affiliate after admin actions");

// holds: burst review and a suspended affiliate
await setCfg({ burstPerHour: 1 });
await click(CODE2, C, S(21));
const p8a = await purchase(C, S(21));
await settle(p8a);
const c8a = await commissionOf(p8a);
ok(c8a.under_review === true && Number((await one("select count(*)::int n from exclusive_affiliate_flags where commission_id = $1 and kind = 'burst' and severity = 'hold'", [c8a.id])).n) === 1, "fraud: a burst of referrals is flagged and held for review");
await setCfg({});
await matureAll();
await sweep();
ok((await commissionOf(p8a)).status === "pending" && (await commissionOf(p8a)).hold_reason === "review", "fraud: a held commission is not released");
await call("select xaff_admin_commission($1, 'clear_review', $2, 'checked') as r", [c8a.id, ADMIN]);
await sweep();
ok((await commissionOf(p8a)).status === "paid", "fraud: cleared by an admin, then released");
await decide(A3, "suspend", "Investigating");
await click(CODE2, C, S(22));
const k8 = await click(CODE3, C, S(22));
ok(k8.reason === "inactive", "fraud: a suspended affiliate's links stop at once");
await decide(A3, "reactivate");
await click(CODE3, C, S(23));
await decide(A3, "suspend", "Investigating");
const p8b = await purchase(C, S(23));
await settle(p8b);
await matureAll();
await sweep();
ok((await commissionOf(p8b)).status === "pending" && ["affiliate_suspended"].includes((await commissionOf(p8b)).hold_reason), "fraud: a suspended affiliate's commission is held, not released");
await decide(A3, "reactivate");
await sweep();
ok((await commissionOf(p8b)).status === "paid", "fraud: released after reactivation");

// ═══ a commission step that fails never fails the payment ═══
if (!MUTANT) {
  const good = await fnBody("xaff_on_purchase_paid");
  await db.exec(`create or replace function public.xaff_on_purchase_paid(p_purchase uuid) returns jsonb language plpgsql security definer set search_path = public as $$ begin raise exception 'boom'; end; $$`);
  await click(CODE2, C, S(24));
  const p9 = await purchase(C, S(24));
  const s9 = await settle(p9);
  ok(s9.ok === true && (await one("select status from sub_purchases where reference = $1", [p9])).status === "paid", "safety: the commission step failed, the payment still settled");
  ok((await commissions(p9)) === 0 && Number((await one("select count(*)::int n from exclusive_affiliate_retry r join sub_purchases p on p.id = r.purchase_id where p.reference = $1 and r.done_at is null", [p9])).n) === 1, "safety: the step is queued for the sweep");
  await db.exec(good);
  const sw9 = await sweep();
  ok(sw9.retried === 1 && (await commissions(p9)) === 1, "safety: the sweep finishes it");
  ok((await sweep()).retried === 0 && (await commissions(p9)) === 1, "safety: and never twice");
}

// ═══ 9 · duplicates (single connection) ═══
const dupRef = await purchase(C, S(25));
await click(CODE2, C, S(25));
await settle(dupRef);
const dup2 = await settle(dupRef);
const pid = (await one("select id from sub_purchases where reference = $1", [dupRef])).id;
await call("select xaff_process($1, 'paid') as r", [pid]);
await call("select xaff_process($1, 'paid') as r", [pid]);
ok(dup2.duplicate === true && (await commissions(dupRef)) === 1, "9. duplicate settlement + replayed steps: exactly one commission");

// ═══ final checks ═══
for (const u of [A1, A2, A3, C, C2]) await creatorInvariants(u, `final ${u.slice(-2)}`);
ok((await aiSnapshot()) === aiBefore, "8. the AI wallet, AI affiliate accounts, AI commissions and referral attributions are untouched");
const aiNames = /\b(affiliate_accounts|affiliate_commissions|referral_attributions|grant_affiliate_commission|ai_product_balances|ai_product_ledger|share_links)\b/;
ok(!aiNames.test(m0317.replace(/^\s*--.*$/gm, "")) && !aiNames.test(m0318.replace(/^\s*--.*$/gm, "")), "8. 0317/0318 never name an AI affiliate or AI wallet table or function");
ok(!/\b(coin_|frenz_coin)/.test(m0318.replace(/^\s*--.*$/gm, "")), "D2. never Frenz Coin");
const grants = await q(`select p.proname, has_function_privilege('authenticated', p.oid, 'execute') auth, has_function_privilege('anon', p.oid, 'execute') anon from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'xaff_%'`);
ok(grants.length >= 17 && grants.every((g) => !g.auth && !g.anon), `security: no xaff_ function is executable by anon or authenticated (${grants.length})`);
const writes = await q(`select c.relname, has_table_privilege('authenticated', c.oid, 'insert') i, has_table_privilege('authenticated', c.oid, 'update') u from pg_class c where c.relname like 'exclusive_affiliate%' and c.relkind = 'r'`);
ok(writes.length === 7 && writes.every((w) => !w.i && !w.u), "security: members can't insert or update any programme table");
ok(Number((await one("select count(*)::int n from sub_purchases where status = 'paid'")).n) > 20, "sanity: the run settled real purchases");

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nALL PASSED${MUTANT ? ` — mutant ${MUTANT} NOT caught` : ""}`);
process.exitCode = failures ? 1 : 0;
