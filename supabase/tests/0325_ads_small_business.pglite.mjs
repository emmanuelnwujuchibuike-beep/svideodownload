// 0325 — trial credit, webhook activation, referral commission and location targeting, on the REAL functions in PGlite.
//   node 0325_ads_small_business.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Replays every migration in order (the ones needing Supabase's own schemas fail on those statements only, as they would
// on any plain Postgres), then drives the money path the way the webhook does: ad_payment_begin, ad_payment_settle,
// activate_ad_campaign.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-review        a campaign using the trial goes live with no admin          -> free ads with nobody looking
//   second-trial     the used-claim check is skipped                             -> one account claims twice
//   email-reuse      the same-email check is skipped                             -> a second account on one mailbox
//   commission-gross commission is worked out from the price before the credit   -> commission on free money
//   no-window        the 90-day window is not checked                            -> commission for ever
//   unpaid-settle    ad_trial_settle stops checking the total is zero            -> a paid campaign for free
import { readdirSync, readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { split, STUB, U } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const db = new PGlite();
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const rpc = async (sql, params = []) => Object.values((await one(sql, params)) ?? {})[0];
const throws = async (sql, params = []) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };

for (const s of split(STUB)) await db.exec(s);
await db.exec(`alter table auth.users add column if not exists phone text, add column if not exists phone_confirmed_at timestamptz, add column if not exists created_at timestamptz default now()`);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) for (const s of split(readFileSync(`${dir}/${f}`, "utf8"))) { try { await db.exec(s); } catch { /* needs a Supabase schema this harness lacks */ } }
// and 0325 twice
for (const s of split(readFileSync(`${dir}/0325_ads_small_business.sql`, "utf8"))) { try { await db.exec(s); } catch (e) { ok(false, `0325 applies twice: ${e.message.slice(0, 120)}`); } }

const fnBody = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutate = async (name, from, to) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant on ${name} did not apply`); await db.exec(m); };
if (MUTANT === "no-review") await mutate("activate_ad_campaign", "coalesce(c.trial_credit_minor, 0) > 0 then", "false then");
if (MUTANT === "second-trial") {
  await db.exec("drop index public.ad_trial_claims_user_uidx");
  await mutate("ad_trial_status", "where user_id = p_user and status = 'used'", "where false");
  await mutate("ad_trial_status", "and c.payment_verified_at is not null and not (c.payment_method = 'trial' and c.status = 'rejected')", "and false");
  // the one-per-email index is a second layer that also stops the same account: without it too, nothing is left
  await db.exec("drop index public.ad_trial_claims_email_uidx");
}
if (MUTANT === "email-reuse") await db.exec("drop index public.ad_trial_claims_email_uidx");
if (MUTANT === "email-reuse") await mutate("ad_trial_status", "where email_norm = public.ad_email_norm(v_email) and user_id <> p_user and status <> 'released'", "where false");
if (MUTANT === "commission-gross") await mutate("ad_referral_on_attempt", "floor(new.amount_cents::numeric * s.referral_commission_bp / 10000)::bigint", "floor((new.amount_cents + 800)::numeric * s.referral_commission_bp / 10000)::bigint");
if (MUTANT === "no-window") await mutate("ad_referral_on_attempt", "or v_r.window_ends_at < now()", "");
if (MUTANT === "unpaid-settle") {
  await mutate("ad_trial_settle", "if v_total <> 0 or v_trial <= 0 then", "if false then");
  // the quote's own zero-total check is the second layer: without it too, nothing is left
  await mutate("ad_trial_settle", " or v_q.total_minor <> 0", "");
}

// ── fixtures ──
// the sign-up trigger writes columns this harness's stub profile lacks, and profiles are inserted below
await db.exec("alter table auth.users disable trigger user");
const emails = { 1: "ada@gmail.com", 2: "bola@shop.test", 3: "chi@shop.test", 4: "creator@t.test", 5: "A.DA+ads@gmail.com", 6: "dupe@shop.test", 7: "late@shop.test", 8: "paid@shop.test", 9: "unverified@shop.test" };
for (const [n, e] of Object.entries(emails)) {
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, $3)", [U(Number(n)), e, Number(n) === 9 ? null : new Date().toISOString()]);
  await db.query("insert into public.profiles (id) values ($1) on conflict do nothing", [U(Number(n))]);
}
await db.exec("update public.ad_platform_settings set payments_enabled = true, ads_enabled = true, applications_open = true");
const placement = (await one("select p.id, p.format_code from public.ad_placements p where p.code = 'feed_banner'"));
ok(!!placement, "the Feed placement exists");
await db.query("update public.ad_placements set enabled = true where id = $1", [placement.id]);
await db.query("update public.ad_formats set enabled = true where code = $1", [placement.format_code]);
const duration = (await one("select id from public.ad_durations where duration_days = 7"));

let seq = 0;
const uuid = () => `11111111-1111-4111-8111-${String(++seq).padStart(12, "0")}`;
const advertiserOf = async (u) => {
  const a = await one("select id from public.advertisers where user_id = $1", [u]);
  if (a) return a.id;
  return (await one("insert into public.advertisers (user_id, business_name, display_name, status) values ($1, 'Shop', 'Shop', 'active') returning id", [u])).id;
};
/** A priced application at awaiting_payment, as submitApplication leaves it. */
const application = async (u, total, opts = {}) => {
  const id = uuid();
  await db.query(
    `insert into public.ad_campaigns (id, application_id, advertiser_id, name, placement_id, duration_id, status, currency, total_amount_minor, duration_days, rules_accepted_at, rules_version, quoted_at, pricing_model, target_views, target_locations)
     values ($1, $1, $2, 'Shop ad', $3, $4, 'awaiting_payment', 'USD', $5, 7, now(), 'test', now(), $6, $7, $8::jsonb)`,
    [id, await advertiserOf(u), placement.id, duration.id, total, opts.views ? "views_based" : "fixed_period", opts.views ?? null, JSON.stringify(opts.targets ?? [])],
  );
  await db.query(
    `insert into public.ad_creatives (campaign_id, format_code, media_type, status, validation_status, url_validation_status, destination_url, media_url, storage_path, width, height, file_size_bytes, moderation_status)
     values ($1, $2, 'image', 'active', 'valid', 'valid', 'https://shop.test/', 'https://cdn.test/a.webp', $3, 1200, 628, 1000, 'approved')`,
    [id, placement.format_code, `x/${id}.webp`],
  );
  return id;
};
const apply = (u, app, device = null, print = null) => rpc("select ad_trial_apply($1, $2, $3, $4)", [u, app, device, print]);
const totalOf = async (app) => (await one("select sum(total_amount_minor)::int t, sum(trial_credit_minor)::int c from public.ad_campaigns where application_id = $1", [app]));
const quote = async (u, app) => {
  const { t } = await totalOf(app);
  return (await one("insert into public.ad_payment_quotes (application_id, user_id, currency, total_minor, lines, expires_at) values ($1, $2, 'USD', $3, '[]'::jsonb, now() + interval '30 minutes') returning id", [app, u, t])).id;
};
const begin = async (u, app, qid, ref, provider = "flutterwave", paidCurrency = "USD", providerAmount = null) => {
  const { t } = await totalOf(app);
  return rpc("select ad_payment_begin($1, $2, $3, $4, $5, $6, $7, $8, $9, '{}'::jsonb)", [u, app, qid, ref, provider, t, paidCurrency, providerAmount ?? t, providerAmount ? 133100 : null]);
};
const settle = (ref, provider, amount, currency, chargeId = `ch_${ref}`) => rpc("select ad_payment_settle($1, $2, $3, $4, $5, $6, false, 'test webhook')", [ref, provider, amount, currency, chargeId, null]);
const activate = (c, role = "system", actor = null) => rpc("select activate_ad_campaign($1, $2, $3)", [c, actor, role]);
const statusOf = async (c) => (await one("select status, review_flags, payment_verified_at, payment_method, trial_credit_minor::int trial from public.ad_campaigns where id = $1", [c]));
const payApp = async (u, total) => {
  const app = await application(u, total);
  const qid = await quote(u, app);
  const ref = `frenz_ad_${app}`;
  await begin(u, app, qid, ref);
  return { app, ref };
};

// ── 1. payment webhook activation ──
{
  const u = U(8);
  const app = await application(u, 1500);
  ok((await activate(app)).ok === false && (await statusOf(app)).status === "awaiting_payment", "an unpaid campaign cannot be activated");
  ok(!!(await throws("update public.ad_campaigns set status = 'active', start_at = now(), end_at = now() + interval '1 day' where id = $1", [app])), "nothing can mark an unpaid campaign active, even directly");
  const qid = await quote(u, app);
  const ref = `frenz_ad_${app}`;
  ok((await begin(u, app, qid, ref)).ok === true, "checkout opens for the quoted USD amount");
  ok((await statusOf(app)).status === "payment_processing", "opening a checkout does not pay for anything");
  ok((await activate(app)).ok === false, "a client coming back from checkout cannot activate it");
  let r = await settle(ref, "flutterwave", 1000, "USD");
  ok(r.ok === false && r.reason === "mismatch", "a short payment never settles");
  ok((await statusOf(app)).payment_verified_at === null, "a short payment verifies nothing");

  const app2 = await application(u, 1500);
  const ref2 = `frenz_ad_${app2}`;
  await begin(u, app2, await quote(u, app2), ref2);
  r = await settle(ref2, "paystack", 1500, "USD");
  ok(r.ok === false && r.reason === "provider_mismatch", "another provider's word is refused");
  r = await settle(ref2, "flutterwave", 1500, "USD", "ch_real");
  ok(r.ok === true, "the provider's verified charge settles it");
  ok((await statusOf(app2)).status === "paid" && (await statusOf(app2)).payment_verified_at !== null, "settled means paid");
  const a = await activate(app2);
  ok(a.ok === true && (await statusOf(app2)).status === "active", "a paid campaign with no trial goes live automatically");
  r = await settle(ref2, "flutterwave", 1500, "USD", "ch_real");
  ok(r.ok === true && r.already === true, "a repeated webhook changes nothing");
  const rec = await one("select charge_id, paid_amount::int paid, paid_currency, amount_cents::int usd, currency from public.ai_topup_attempts where reference = $1", [ref2]);
  ok(rec.charge_id === "ch_real" && rec.paid === 1500 && rec.paid_currency === "USD", "the provider's reference and the amount and currency charged are stored");

  const app3 = await application(u, 300);
  const ref3 = `frenz_ad_${app3}`;
  await begin(u, app3, await quote(u, app3), ref3, "paystack", "NGN", 399381);
  r = await settle(ref3, "paystack", 399381, "NGN", "ch_ngn");
  const rec3 = await one("select amount_cents::int usd, currency, paid_amount::int paid, paid_currency from public.ai_topup_attempts where reference = $1", [ref3]);
  ok(r.ok === true && rec3.usd === 300 && rec3.currency === "USD" && rec3.paid === 399381 && rec3.paid_currency === "NGN", "a naira charge is recorded as paid, and the amount stays USD cents");
}

// ── 2. trial credit ──
{
  const u = U(1);
  ok((await rpc("select ad_trial_status($1)", [u])).eligible === true, "a new advertiser with a verified email may have it");
  ok((await rpc("select ad_trial_status($1)", [U(9)])).reason === "email_unverified", "an unverified email may not");

  const app = await application(u, 800);
  const r = await apply(u, app, "dev-1", "fp-1");
  ok(r.credit_applied === 800, "the default credit is $8");
  const t = await totalOf(app);
  ok(t.t === 0 && t.c === 800, "what is charged falls by the credit");
  const qid = await quote(u, app);
  ok((await rpc("select ad_trial_settle($1, $2, $3)", [U(2), app, qid])).ok === false, "only its owner can settle it");
  const s = await rpc("select ad_trial_settle($1, $2, $3)", [u, app, qid]);
  ok(s.ok === true && (await statusOf(app)).status === "paid" && (await statusOf(app)).payment_method === "trial", "a campaign the credit covers settles with no provider");
  const held = await activate(app);
  ok(held.ok === false && (await statusOf(app)).status === "validating", "it does not go live on its own");
  ok((await statusOf(app)).review_flags.includes("trial_review"), "it says why it waits");
  ok((await activate(app, "admin", U(4))).ok === true && (await statusOf(app)).status === "active", "an admin's activation is the approval");
  ok((await one("select status from public.ad_trial_claims where user_id = $1", [u])).status === "used", "the credit is now spent");
  ok(!(await one("select 1 x from public.ai_topup_attempts where item_id = $1", [app])), "no payment row was invented for it");

  const again = await application(u, 800);
  const r2 = await apply(u, again);
  ok(r2.credit_applied === 0, "one per account");
  ok((await totalOf(again)).t === 800, "the second campaign pays in full");

  const dupMail = await application(U(5), 800);
  ok((await apply(U(5), dupMail)).credit_applied === 0, "one per verified email, even written A.DA+ads@");

  const dev = await application(U(6), 800);
  const rd = await apply(U(6), dev, "dev-1", "fp-other");
  ok(rd.credit_applied === 800 && rd.flags.includes("duplicate_device"), "a duplicate device is flagged, not refused");
  const q6 = await quote(U(6), dev);
  await rpc("select ad_trial_settle($1, $2, $3)", [U(6), dev, q6]);
  await activate(dev);
  ok((await statusOf(dev)).review_flags.includes("trial_duplicate_device"), "the admin sees the duplicate device");

  // part-paid: the credit lowers the checkout, the webhook still decides
  const pu = U(2);
  const part = await application(pu, 2000);
  await apply(pu, part);
  ok((await totalOf(part)).t === 1200, "$20 less the $8 credit charges $12");
  ok((await rpc("select ad_trial_settle($1, $2, $3)", [pu, part, await quote(pu, part)])).ok === false, "a campaign with money left to pay cannot use the free door");
  const qp = (await one("select id from public.ad_payment_quotes where application_id = $1 and status = 'open' order by created_at desc limit 1", [part])).id;
  const refP = `frenz_ad_${part}`;
  await begin(pu, part, qp, refP);
  ok((await settle(refP, "flutterwave", 800, "USD")).ok === false, "paying the credit amount only does not settle $12");

  // re-submitting another application moves the reservation, never doubles it
  const cu = U(3);
  const first = await application(cu, 800);
  await apply(cu, first);
  const second = await application(cu, 800);
  ok((await apply(cu, second)).credit_applied === 800, "the credit moves to the application being submitted");
  ok((await totalOf(first)).t === 800 && (await totalOf(first)).c === 0, "and the first goes back to full price");
  ok((await q("select 1 from public.ad_trial_claims where user_id = $1 and status <> 'released'", [cu])).length === 1, "still only one live claim");

  // resubmitting the same application with the prices re-locked
  await db.query("update public.ad_campaigns set total_amount_minor = 800, trial_credit_minor = 0 where application_id = $1", [second]);
  ok((await apply(cu, second)).credit_applied === 800 && (await totalOf(second)).t === 0, "re-submitting applies it once");

  // refused before it ran: the free start comes back
  const qr = await quote(cu, second);
  await rpc("select ad_trial_settle($1, $2, $3)", [cu, second, qr]);
  await activate(second);
  await db.query("update public.ad_campaigns set status = 'rejected' where id = $1", [second]);
  ok((await rpc("select ad_trial_status($1)", [cu])).eligible === true, "an ad rejected before it ran gives the credit back");

  ok(!!(await throws("update public.ad_campaigns set trial_credit_minor = 0 where id = $1", [app])), "the credit on a settled campaign cannot be rewritten");

  const vu = U(7);
  const views = await application(vu, 800, { views: 1000 });
  ok((await apply(vu, views)).credit_applied === 0, "the credit never buys guaranteed views");
  await db.exec("update public.ad_platform_settings set trial_credit_minor = 500");
  ok((await rpc("select ad_trial_status($1)", [vu])).credit_minor === 500, "the amount is the admin's");
  await db.exec("update public.ad_platform_settings set trial_enabled = false");
  ok((await rpc("select ad_trial_status($1)", [vu])).eligible === false, "the admin can switch it off");
  await db.exec("update public.ad_platform_settings set trial_enabled = true, trial_credit_minor = 800");
}

// ── 3. referral commission ──
{
  const creator = U(4);
  const code = await rpc("select ad_referral_code_for($1)", [creator]);
  ok(/^[A-Z0-9]{8}$/.test(code) && (await rpc("select ad_referral_code_for($1)", [creator])) === code, "a creator has one stable code");
  ok((await rpc("select ad_referral_attach($1, $2)", [creator, code])).reason === "self", "no referring yourself");
  ok((await rpc("select ad_referral_attach($1, $2)", [U(8), code])).reason === "existing_advertiser", "an account that already paid for an ad cannot be referred");

  const adv = U(7);
  ok((await rpc("select ad_referral_attach($1, $2)", [adv, code])).ok === true, "a new advertiser is attached to the creator");
  const other = await rpc("select ad_referral_code_for($1)", [U(2)]);
  ok((await rpc("select ad_referral_attach($1, $2)", [adv, other])).reason === "already_referred", "the first referral stands");
  const win = await one("select extract(day from window_ends_at - attributed_at)::int d from public.ad_referrals where advertiser_user_id = $1", [adv]);
  ok(win.d === 90, "the window is 90 days");

  const app = await application(adv, 2000);
  await apply(adv, app);
  ok((await totalOf(app)).t === 1200, "this advertiser uses the $8 credit on a $20 campaign");
  const ref = `frenz_ad_${app}`;
  await begin(adv, app, await quote(adv, app), ref);
  ok(!(await one("select 1 x from public.ad_referral_commissions where payment_reference = $1", [ref])), "an unpaid checkout earns nothing");
  await settle(ref, "flutterwave", 1200, "USD");
  let c = await one("select commission_minor::int m, base_minor::int b, rate_bp, status from public.ad_referral_commissions where payment_reference = $1", [ref]);
  ok(c && c.b === 1200 && c.m === 180 && c.rate_bp === 1500, "15% of the $12 really paid is $1.80: the free $8 earns nothing");
  ok(c?.status === "pending", "and it is held first");
  ok((await rpc("select ad_referral_release(10)")).paid === 0, "not released before the hold ends");
  await settle(ref, "flutterwave", 1200, "USD");
  ok((await q("select 1 from public.ad_referral_commissions where payment_reference = $1", [ref])).length === 1, "a repeated webhook pays one commission");

  await db.query("update public.ad_referral_commissions set available_at = now() - interval '1 minute' where payment_reference = $1", [ref]);
  ok((await rpc("select ad_referral_release(10)")).paid === 1, "released once the hold ends");
  const bal = await one("select available_cents::int a from public.sub_balances where creator_id = $1", [creator]);
  ok(bal.a === 180, "it lands in the creator's existing withdrawable balance");
  ok(!!(await one("select 1 x from public.sub_ledger where creator_id = $1 and kind = 'ad_referral_commission' and amount_cents = 180", [creator])), "with its own ledger row");
  ok((await rpc("select ad_referral_summary($1)", [creator])).paid_minor === 180, "and shows in the creator's summary");

  await db.query("update public.ai_topup_attempts set status = 'refunded' where reference = $1", [ref]);
  const after = await one("select available_cents::int a, debt_cents::int d from public.sub_balances where creator_id = $1", [creator]);
  ok(after.a === 0 && after.d === 0, "a refund takes the paid commission back");
  ok((await one("select status from public.ad_referral_commissions where payment_reference = $1", [ref])).status === "reversed", "and marks it reversed");

  // a second payment inside the window earns, one after it does not
  const { ref: ref2 } = await payApp(adv, 1000);
  await settle(ref2, "flutterwave", 1000, "USD");
  ok((await one("select commission_minor::int m from public.ad_referral_commissions where payment_reference = $1", [ref2]))?.m === 150, "more spend inside the window earns too");
  await db.query("update public.ad_referrals set window_ends_at = now() - interval '1 day' where advertiser_user_id = $1", [adv]);
  const { ref: ref3 } = await payApp(adv, 1000);
  await settle(ref3, "flutterwave", 1000, "USD");
  ok(!(await one("select 1 x from public.ad_referral_commissions where payment_reference = $1", [ref3])), "nothing after the 90 days");

  await db.exec("update public.ad_platform_settings set referral_commission_bp = 2000");
  await db.query("update public.ad_referrals set window_ends_at = now() + interval '1 day' where advertiser_user_id = $1", [adv]);
  const { ref: ref4 } = await payApp(adv, 1000);
  await settle(ref4, "flutterwave", 1000, "USD");
  ok((await one("select commission_minor::int m from public.ad_referral_commissions where payment_reference = $1", [ref4]))?.m === 200, "the rate is the admin's");
  await db.exec("update public.ad_platform_settings set referral_commission_bp = 1500");

  // a free campaign never touches the attempt ledger, so it can never pay a commission
  const free = U(3);
  await db.query("delete from public.ad_referrals where advertiser_user_id = $1", [free]);
  ok((await rpc("select ad_referral_attach($1, $2)", [free, code])).ok === true, "a referred advertiser on a free trial");
  const fa = await application(free, 800);
  await apply(free, fa);
  await rpc("select ad_trial_settle($1, $2, $3)", [free, fa, await quote(free, fa)]);
  ok(!(await one("select 1 x from public.ad_referral_commissions where advertiser_user_id = $1", [free])), "earns the creator nothing");
}

// ── 4. targeting in the serving snapshot ──
{
  const u = U(8);
  const targets = [{ country: "NG" }, { country: "KE", city: "Nairobi" }];
  const app = await application(u, 1000, { targets });
  const ref = `frenz_ad_${app}`;
  await begin(u, app, await quote(u, app), ref);
  await settle(ref, "flutterwave", 1000, "USD");
  const act = await activate(app);
  ok(act.ok === true, `the targeted campaign goes live ${JSON.stringify(act)}`);
  const snap = await rpc("select ad_serving_snapshot()");
  const row = snap.campaigns.find((c) => c.id === app);
  ok(!!row && row.target_locations.length === 2 && row.target_locations[0].country === "NG" && row.target_locations[1].city === "Nairobi", "a live campaign ships its targeting to the ad server");
  const anywhere = snap.campaigns.find((c) => c.id !== app);
  ok(!!anywhere && Array.isArray(anywhere.target_locations) && anywhere.target_locations.length === 0, "and an untargeted one ships none");
  ok(!!(await throws("update public.ad_campaigns set target_locations = '{}'::jsonb where id = $1", [app])), "targeting must be a list");
}

// ── 5. the end summary, house ads, audience ──
{
  const r1 = await rpc("select count(*)::int from ad_campaign_end_notices(50)");
  ok(r1 === 0, "nothing still running gets a summary");
  const live = await one("select id from public.ad_campaigns where status = 'active' limit 1");
  await db.query("update public.ad_campaigns set status = 'expired' where id = $1", [live.id]);
  const liveCr = await one("select id from public.ad_creatives where campaign_id = $1 limit 1", [live.id]);
  await db.query("insert into public.ad_campaign_daily_stats (campaign_id, creative_id, placement_code, day, impressions, clicks) values ($1, $2, 'feed_banner', current_date, 40, 4)", [live.id, liveCr.id]);
  const rows = await q("select * from ad_campaign_end_notices(50)");
  ok(rows.length === 1 && Number(rows[0].impressions) === 40 && Number(rows[0].clicks) === 4, "an ended campaign gets one summary with its totals");
  ok((await q("select * from ad_campaign_end_notices(50)")).length === 0, "and only once");

  ok((await rpc("select track_house_ad_events($1::jsonb)", [JSON.stringify([{ slot: "feed_inline", kind: "impression" }, { slot: "feed_inline", kind: "click" }, { slot: "BAD SLOT", kind: "click" }, { slot: "feed_inline", kind: "purchase" }])])) === 2, "house ad events are checked");
  const h = await one("select impressions::int i, clicks::int c from public.ad_house_daily where slot_id = 'feed_inline'");
  ok(h.i === 1 && h.c === 1, "and counted apart");
  ok(!(await one("select has_table_privilege('anon', 'public.ad_house_daily', 'select') v")).v, "visitors cannot read them");
  for (const f of ["ad_trial_apply(uuid, uuid, text, text)", "ad_trial_settle(uuid, uuid, uuid)", "ad_referral_attach(uuid, text)", "ad_referral_release(integer)", "ad_referral_summary(uuid)", "ad_audience_refresh(boolean)", "ad_campaign_end_notices(integer)"]) {
    for (const role of ["anon", "authenticated"]) ok(!(await one(`select has_function_privilege('${role}', 'public.${f}', 'execute') v`)).v, `${role} cannot call ${f}`);
  }

  await db.exec("update public.ad_platform_settings set geo_reliable_since = now() - interval '1 hour'");
  const ins = "insert into public.analytics_events (event_id, event_type, visitor_id, session_id, occurred_at, country, city, is_bot) values (gen_random_uuid(), 'page_view', $1, $1, $2, $3, $4, $5)";
  const old = new Date(Date.now() - 2 * 86400000).toISOString();
  const now = new Date().toISOString();
  await db.query(ins, [uuid(), old, "NL", "Amsterdam", false]);
  await db.query(ins, [uuid(), now, "NG", "Lagos", false]);
  await db.query(ins, [uuid(), now, "NG", "Lagos", false]);
  await db.query(ins, [uuid(), now, "US", "Ashburn", true]);
  const au = await rpc("select ad_audience_refresh(true)");
  ok(au.ok === true, "the audience stats compute");
  const st = await one("select active_visitors_30d::int a, views_30d::int v, countries, cities from public.ad_audience_stats");
  ok(st.a === 3 && st.v === 3, "bots are not an audience");
  ok(st.countries.length === 1 && st.countries[0].code === "NG" && st.cities[0].city === "Lagos", "locations recorded before the fix are not counted: no Amsterdam");
  ok((await rpc("select ad_audience_refresh(false)")).skipped === "fresh", "and it runs once a day");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
