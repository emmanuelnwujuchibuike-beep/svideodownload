// Exclusive affiliate programme (0317 + 0318) — REAL concurrency on a real PostgreSQL server with SEPARATE
// connections (PGlite is one connection and can't interleave transactions). 2026-11-01.
//
//   PGTEST_URL=postgres://postgres:...@127.0.0.1:55432/postgres node xaff_concurrency.pg.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Local servers only: refuses any host that isn't 127.0.0.1 / localhost, creates its own throwaway database and drops
// it at the end. Never point it at Supabase. READ COMMITTED, like Supabase.
//
// Forced overlap (not hoped for): connection A opens a transaction and settles / sweeps, holding its lock; connection
// B's competing call is confirmed BLOCKED on a lock in pg_stat_activity; then A commits and B finishes. Plus bursts of
// 16 simultaneous connections.
//
//   1 · the same payment settled by 16 callers at once (webhook + return page + reconcile)  -> ONE commission
//   2 · forced: A settles inside an open transaction, B settles the same reference          -> B is a duplicate
//   3 · two DIFFERENT checkouts of one (subscriber, creator) pair paid at the same time    -> ONE first-purchase commission
//   4 · a step the trigger deferred, replayed by 16 sweeps at once                          -> ONE commission
//   5 · 16 sweeps crediting the same matured commissions at once                            -> each paid in exactly once
//   6 · forced: a refund while a sweep is crediting the same commission (both orders)       -> money in and out once
//
// --mutant=<name> removes one protection; the run must FAIL:
//   dup          no unique index on purchase_id and no duplicate checks in xaff_on_purchase_paid
//   no-credit-guards the sweep reads the balance and the commissions WITHOUT `for update`, skips the balance upsert, and the ledger reference is
//                random (no unique key to collide on)                                          -> paid in twice
import { readFileSync } from "node:fs";
import pg from "pg";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const base = process.env.PGTEST_URL;
if (!base) throw new Error("PGTEST_URL is required (a LOCAL PostgreSQL)");
if (!["127.0.0.1", "localhost"].includes(new URL(base).hostname)) throw new Error("refusing a non-local database");

const DB = `xaff_${Date.now()}`;
const admin = new pg.Client({ connectionString: base });
await admin.connect();
await admin.query(`create database ${DB} encoding 'UTF8' template template0 lc_collate 'C' lc_ctype 'C'`);
const url = new URL(base);
url.pathname = `/${DB}`;
const connect = async (name = "xaff") => {
  const c = new pg.Client({ connectionString: url.toString(), application_name: name });
  await c.connect();
  return c;
};
let failures = 0;
const ok = (c, m) => {
  if (!c) failures++;
  console.log(`${c ? "PASS" : "FAIL"}  ${m}`);
};
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const db = await connect("setup");
try {
  await db.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
    end $$;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$ select false $$;
    create table public.profiles (id uuid primary key, handle text, is_suspended boolean not null default false, created_at timestamptz not null default now() - interval '400 days');
    create table public.notifications (id bigint generated always as identity primary key, user_id uuid, actor_id uuid, type text, data jsonb, post_id uuid, created_at timestamptz default now());
    create table public.reward_profiles (user_id uuid primary key, qualification_status text, qualified_at timestamptz, restricted boolean default false, qualification_reviewed_by uuid);
    create table public.withdrawal_requests (id uuid primary key default gen_random_uuid(), user_id uuid, credits integer not null default 0, amount_usd_cents integer not null default 0, rate_snapshot jsonb, status text, payout_method text, payout_details jsonb, review_note text, reviewed_by uuid, payout_reference text, created_at timestamptz default now(), updated_at timestamptz default now(), completed_at timestamptz);
    create table public.reports (id uuid primary key default gen_random_uuid(), reporter_id uuid, target_type text not null, target_id uuid not null, reason text not null, note text, status text not null default 'open', created_at timestamptz not null default now());
    create table public.creator_notification_prefs (viewer_id uuid, target_id uuid);
    create table public.settings (key text primary key, value jsonb);
    insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 120) g;
    insert into public.profiles (id) select id from auth.users;
    insert into public.settings (key, value) values ('landing', '{"frenzRewards":{"sub":{"holdWorkingHours":0},"exclusiveAffiliate":{"burstPerHour":1000}}}');
  `);
  for (const f of ["0227_sub_monetization.sql", "0231_sub_promo_dismiss.sql", "0237_sub_post_thumbs.sql", "0239_private_post_interactions.sql", "0247_sub_settlement_hardening.sql", "0250_sub_membership_lifecycle.sql", "0254_payout_reversal_dispute_restore.sql", "0256_withdrawal_rejection_settles_debt.sql", "0258_withdrawal_flat_fee.sql", "0277_sub_bundles_promotions.sql", "0316_sub_working_hours_hold.sql", "0317_exclusive_affiliates.sql", "0318_exclusive_affiliate_functions.sql"]) {
    await db.query(readFileSync(`${dir}/${f}`, "utf8"));
  }
  const fnBody = async (name) => (await db.query(`select pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1`, [name])).rows[0].d;
  const mutate = async (name, from, to) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant ${MUTANT} did not apply (${name})`); await db.query(m); };
  if (MUTANT === "dup") {
    await db.query("drop index public.exclusive_affiliate_commissions_purchase_uidx");
    await mutate("xaff_on_purchase_paid", "if exists (select 1 from public.exclusive_affiliate_commissions where purchase_id = v_p.id) then", "if false then");
    await mutate("xaff_on_purchase_paid", "on conflict (purchase_id) do nothing", "");
  } else if (MUTANT === "no-credit-guards") {
    // (the insert-on-conflict waits for an in-flight update of the same balance row, so it is a guard too)
    await mutate("xaff_release", "insert into public.sub_balances (creator_id) values (v_aff) on conflict (creator_id) do nothing;", "");
    await mutate("xaff_release", "select * into v_b from public.sub_balances where creator_id = v_aff for update;", "select * into v_b from public.sub_balances where creator_id = v_aff;");
    await mutate("xaff_release", "order by available_at, id for update loop", "order by available_at, id loop");
    await mutate("xaff_release", "'xaff:' || v_c.id::text || ':' || v_seq::text,", "'xaff:' || v_c.id::text || ':' || gen_random_uuid()::text,");
  } else if (MUTANT) throw new Error(`unknown mutant ${MUTANT}`);

  const one = async (c, s, p) => (await c.query(s, p)).rows[0];
  const ADMIN = U(1);
  const AFF = U(2);
  const CREATOR = U(3);
  for (const u of [AFF]) {
    await db.query("select xaff_apply($1, 'Instagram', null, null)", [u]);
    await db.query("select xaff_admin_decide($1, 'approve', $2, null, null)", [u, ADMIN]);
  }
  await db.query("insert into exclusive_affiliate_creator_optins (creator_id, opted_in) values ($1, true)", [CREATOR]);
  // the affiliate's SUB balance row exists up front, so a mutant that drops the sweep's upsert still reaches the race
  await db.query("insert into sub_balances (creator_id) values ($1) on conflict (creator_id) do nothing", [AFF]);
  const CODE = (await one(db, "select code from exclusive_affiliates where user_id = $1", [AFF])).code;
  let refN = 0;
  const purchase = async (sub) => {
    const ref = `frenz_sub_c${++refN}`;
    await db.query(`insert into sub_purchases (creator_id, subscriber_id, price_cents, fee_cents, total_cents, fee_bp, charged_currency, charged_minor, reference, hold_days) values ($1, $2, 1000, 100, 1100, 1000, 'NGN', 165000, $3, 0)`, [CREATOR, sub, ref]);
    return ref;
  };
  const refer = (sub) => db.query("select xaff_record_click($1, $2, $3)", [CODE, CREATOR, sub]);
  const count = async (ref) => Number((await one(db, "select count(*)::int n from exclusive_affiliate_commissions c join sub_purchases p on p.id = c.purchase_id where p.reference = $1", [ref])).n);
  const waitBlocked = async (name) => {
    for (let i = 0; i < 200; i++) {
      const r = await one(db, "select wait_event_type from pg_stat_activity where datname = $1 and application_name = $2 and state = 'active'", [DB, name]);
      if (r?.wait_event_type === "Lock") return true;
      await new Promise((res) => setTimeout(res, 15));
    }
    return false;
  };
  const burst = async (n, sql, params) => {
    const conns = await Promise.all(Array.from({ length: n }, (_, i) => connect(`burst-${i}`)));
    const out = await Promise.allSettled(conns.map((c) => c.query(sql, params)));
    await Promise.all(conns.map((c) => c.end()));
    return out;
  };

  // 1 · one payment, 16 settlers at once
  await refer(U(10));
  const r1 = await purchase(U(10));
  const o1 = await burst(16, "select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r1]);
  const paid1 = o1.filter((x) => x.status === "fulfilled" && x.value.rows[0].r.ok && !x.value.rows[0].r.duplicate).length;
  ok(paid1 === 1 && (await count(r1)) === 1, `1. 16 simultaneous settlements: ${paid1} settled, ${await count(r1)} commission`);
  ok(Number((await one(db, "select count(*)::int n from sub_ledger where kind = 'earning' and reference = (select 'purchase:' || id from sub_purchases where reference = $1)", [r1])).n) === 1, "1. and one creator earning (unchanged)");

  // 2 · forced overlap on the same reference
  await refer(U(11));
  const r2 = await purchase(U(11));
  const A = await connect("A-2");
  const B = await connect("B-2");
  await A.query("begin");
  await A.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r2]);
  const bP = B.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx') as r", [r2]);
  const blocked2 = await waitBlocked("B-2");
  await A.query("commit");
  const b2 = (await bP).rows[0].r;
  ok(blocked2 && b2.duplicate === true && (await count(r2)) === 1, `2. forced: B blocked on A's lock (${blocked2}), then a duplicate — one commission`);
  await A.end();
  await B.end();

  // 3 · two different checkouts of the same pair, paid at the same moment
  await refer(U(12));
  const r3a = await purchase(U(12));
  const r3b = await purchase(U(12));
  const [x3a, x3b] = await Promise.all([connect("A-3"), connect("B-3")]);
  await x3a.query("begin");
  await x3b.query("begin");
  await x3a.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r3a]);
  const p3b = x3b.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r3b]);
  const blocked3 = await waitBlocked("B-3");
  await x3a.query("commit");
  await p3b;
  await x3b.query("commit");
  await x3a.end();
  await x3b.end();
  const n3 = (await count(r3a)) + (await count(r3b));
  ok(n3 === 1, `3. two checkouts of one pair settled together (B waited: ${blocked3}): ${n3} commission (first purchase only)`);

  // 4 · a deferred step replayed by 16 sweeps / retries at once
  await refer(U(13));
  const r4 = await purchase(U(13));
  await db.query("alter table sub_purchases disable trigger sub_purchases_exclusive_affiliate");
  await db.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r4]);
  await db.query("alter table sub_purchases enable trigger sub_purchases_exclusive_affiliate");
  const pid4 = (await one(db, "select id from sub_purchases where reference = $1", [r4])).id;
  await burst(16, "select xaff_process($1, 'paid')", [pid4]);
  ok((await count(r4)) === 1, `4. one deferred step run by 16 connections at once: ${await count(r4)} commission`);

  // 5 · 16 sweeps crediting the same matured commissions
  await db.query("update exclusive_affiliate_commissions set release_at = now() - interval '1 second' where status = 'pending'");
  const due = Number((await one(db, "select count(*)::int n from exclusive_affiliate_commissions where status = 'pending'")).n);
  const sumDue = Number((await one(db, "select coalesce(sum(commission_cents), 0)::int s from exclusive_affiliate_commissions where status = 'pending'")).s);
  // the race window: commissions already AVAILABLE (committed) when the sweeps start — a payout minimum held them there
  await db.query(`update settings set value = jsonb_set(value, '{frenzRewards,exclusiveAffiliate,payoutMinCents}', '10000000') where key = 'landing'`);
  await db.query("select xaff_release(null, 200)");
  await db.query(`update settings set value = jsonb_set(value, '{frenzRewards,exclusiveAffiliate,payoutMinCents}', '0') where key = 'landing'`);
  ok(Number((await one(db, "select count(*)::int n from exclusive_affiliate_commissions where status = 'available'")).n) === due, `5. ${due} commissions committed as available before the burst`);
  const o5 = await burst(16, "select xaff_release(null, 200) as r", []);
  const errs5 = o5.filter((x) => x.status === "rejected").length;
  const credits = Number((await one(db, "select count(*)::int n from sub_ledger where creator_id = $1 and kind = 'affiliate_commission'", [AFF])).n);
  const bal5 = await one(db, "select available_cents::int a from sub_balances where creator_id = $1", [AFF]);
  ok(errs5 === 0 && credits === due && bal5.a === sumDue, `5. 16 simultaneous sweeps: ${due} commissions due, ${credits} credits, balance ${bal5.a} = ${sumDue}, ${errs5} errors`);

  // 5b · forced: sweep A credits inside an open transaction, sweep B starts on the same available commissions
  for (const sub of [U(20), U(21)]) {
    await refer(sub);
    const r = await purchase(sub);
    await db.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r]);
  }
  await db.query("update exclusive_affiliate_commissions set release_at = now() - interval '1 second' where status = 'pending'");
  await db.query(`update settings set value = jsonb_set(value, '{frenzRewards,exclusiveAffiliate,payoutMinCents}', '10000000') where key = 'landing'`);
  await db.query("select xaff_release(null, 200)");
  await db.query(`update settings set value = jsonb_set(value, '{frenzRewards,exclusiveAffiliate,payoutMinCents}', '0') where key = 'landing'`);
  const before5b = Number((await one(db, "select count(*)::int n from sub_ledger where creator_id = $1 and kind = 'affiliate_commission'", [AFF])).n);
  const avail5b = Number((await one(db, "select count(*)::int n from exclusive_affiliate_commissions where status = 'available'")).n);
  const sA = await connect("A-5b");
  const sB = await connect("B-5b");
  await sA.query("begin");
  await sA.query("select xaff_release(null, 200)");
  const sBP = sB.query("select xaff_release(null, 200)");
  const blocked5b = await waitBlocked("B-5b");
  await sA.query("commit");
  await sBP.catch(() => null);
  await sA.end();
  await sB.end();
  const after5b = Number((await one(db, "select count(*)::int n from sub_ledger where creator_id = $1 and kind = 'affiliate_commission'", [AFF])).n);
  ok(avail5b === 2 && blocked5b && after5b - before5b === 2, `5b. forced: B blocked on A (${blocked5b}); ${avail5b} available commissions credited ${after5b - before5b} times`);

  // 6 · a refund racing a sweep on the same commission, in both orders
  for (const order of ["sweep-first", "refund-first"]) {
    const sub = order === "sweep-first" ? U(14) : U(15);
    await refer(sub);
    const r6 = await purchase(sub);
    await db.query("select settle_sub_purchase($1, 165000, 'NGN', 'trx')", [r6]);
    await db.query("update exclusive_affiliate_commissions set release_at = now() - interval '1 second' where status = 'pending'");
    const before = await one(db, "select available_cents::int a, debt_cents::int d from sub_balances where creator_id = $1", [AFF]);
    const first = await connect(`A-6-${order}`);
    const second = await connect(`B-6-${order}`);
    await first.query("begin");
    if (order === "sweep-first") await first.query("select xaff_release(null, 200)");
    else await first.query("select reverse_sub_purchase($1, 'refunded', null, 'race')", [r6]);
    const secondP = order === "sweep-first" ? second.query("select reverse_sub_purchase($1, 'refunded', null, 'race')", [r6]) : second.query("select xaff_release(null, 200)");
    const blocked6 = await waitBlocked(`B-6-${order}`);
    await first.query("commit");
    await secondP;
    await first.end();
    await second.end();
    const c6 = await one(db, "select c.status, c.clawed_cents::int cl, c.credit_seq::int seq from exclusive_affiliate_commissions c join sub_purchases p on p.id = c.purchase_id where p.reference = $1", [r6]);
    const after = await one(db, "select available_cents::int a, debt_cents::int d from sub_balances where creator_id = $1", [AFF]);
    const credited = Number((await one(db, "select count(*)::int n from sub_ledger where kind = 'affiliate_commission' and reference like $1", [`xaff:%`])).n);
    const net = after.a - after.d - (before.a - before.d);
    ok(c6.status === "reversed" && net === 0, `6. ${order} (B waited: ${blocked6}): reversed, net balance change ${net} (credited ${c6.seq ? "then clawed back" : "never"})`);
    void credited;
  }

  // the money identity over everything above
  const b = await one(db, "select pending_cents::int p, available_cents::int a, held_cents::int h, debt_cents::int d, lifetime_cents::int l, withdrawn_cents::int w from sub_balances where creator_id = $1", [AFF]);
  const led = Number((await one(db, "select coalesce(sum(amount_cents), 0)::int s from sub_ledger where creator_id = $1 and kind in ('affiliate_commission', 'affiliate_reversal')", [AFF])).s);
  ok(b.p + b.a + b.h + b.w - b.d === b.l + led, `invariant: pending+available+held+withdrawn-debt (${b.p + b.a + b.h + b.w - b.d}) = lifetime + affiliate ledger (${b.l} + ${led})`);
  const c = await one(db, "select lifetime_cents::int l from sub_balances where creator_id = $1", [CREATOR]);
  const paid = Number((await one(db, "select coalesce(sum(price_cents), 0)::int s from sub_purchases where creator_id = $1 and status = 'paid'", [CREATOR])).s);
  ok(c.l === paid, `invariant: the creator's lifetime earnings (${c.l}) = paid prices (${paid}) — nothing deducted`);
} finally {
  await db.end();
  await admin.query(`drop database if exists ${DB} with (force)`);
  await admin.end();
}
console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nALL OK${MUTANT ? ` — mutant ${MUTANT} NOT caught` : ""}`);
process.exitCode = failures ? 1 : 0;
