// 0319 (owner, 2026-11-03: "make users deposit … through crypto, with the admin approval when verified") — a Frenz Coin
// deposit in a stablecoin, verified by an administrator, against the REAL functions in PGlite. Run like
// 0299_coin_paystack_deposits.pglite.mjs (from a folder where @electric-sql/pglite is installed, next to
// credit_wallet.shared.mjs):
//   node 0319_crypto_coin_deposits.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the wallet, applies 0278–0281, 0284 and 0299, then 0319 TWICE (idempotent). Pinned: a crypto deposit opens as a
// coin-deposit attempt (provider crypto) with its claim; the member's transaction hash backs ONE live claim per chain;
// nothing is credited until an admin approves, and then exactly once, through settle_coin_deposit (the deposit hold);
// a received amount differing from the requested one needs a note and is what is credited; a rejection needs a reason,
// credits nothing and frees the hash; an unpaid claim expires and stops blocking a new one; a claim with a hash never
// expires; another member can't submit a hash on your claim; every function is service-role only.
//
// --mutant=<name> breaks one thing and the run must FAIL:
//   no-0319        the migration is not applied                            -> no crypto deposit opens
//   shared-tx      the unique transaction index is dropped                 -> two members claim one transaction
//   no-reject-note a rejection without a reason is accepted                -> a silent rejection
//   expire-review  expiry also closes claims waiting for the admin          -> a paid claim is thrown away
//   any-owner      submit_crypto_deposit_tx ignores whose claim it is      -> another member's hash lands on your claim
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
const throws = async (sql, params = []) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };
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
]);
await run(migration(dir));
await run(coinMigration(dir));
await run(depositMigration(dir));
await run(split(read("0281_frenz_coin_restriction_scope.sql")));
await run(split(read("0284_frenz_coin_deposit_hold.sql")));
await run(split(read("0299_frenz_coin_paystack_deposits.sql")));
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 20) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);

const m = split(read("0319_crypto_coin_deposits.sql"));
if (MUTANT !== "no-0319") {
  await run(m);
  await run(m); // twice: idempotent
}
if (MUTANT === "shared-tx") await db.exec("drop index public.crypto_deposit_claims_tx_uidx");
if (MUTANT === "no-reject-note") await mutateFn("review_crypto_deposit", "if length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;\n    update public.crypto_deposit_claims set status = 'rejected'", "update public.crypto_deposit_claims set status = 'rejected'");
if (MUTANT === "expire-review") await mutateFn("expire_crypto_deposits", "where status = 'awaiting_payment' and tx_hash is null and expires_at", "where status in ('awaiting_payment', 'submitted') and expires_at");
if (MUTANT === "any-owner") await mutateFn("submit_crypto_deposit_tx", "if v_c.reference is null or v_c.user_id <> p_user then", "if v_c.reference is null then");

const DEP = { enabled: true, version: 7, holdHours: 1, minCents: 100, maxCents: 500000 };
const TRON = "TQrZ8tKfjW7RkJvFzv5j8yW2v3o7k1nXhq";
const BSC = "0x2f1b6e5b2d3c4a5e6f708192a3b4c5d6e7f80912";
let seq = 0;
const ref = () => `frenz_coin_dep_cx_00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
const begin = (u, reference, cents, key, over = {}) =>
  rpc("select begin_crypto_deposit($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)", [u, reference, cents, over.rail ?? "usdt_trc20", over.asset ?? "USDT", over.chain ?? "TRON", over.address ?? TRON, key, JSON.stringify(over.rules ?? DEP), over.expiry ?? 24]).catch((e) => ({ error: e.message }));
const submit = (u, reference, tx) => rpc("select submit_crypto_deposit_tx($1, $2, $3)", [u, reference, tx]).catch((e) => ({ error: e.message }));
const review = (reference, approve, credited = null, note = null) => rpc("select review_crypto_deposit($1, $2, $3, $4, $5)", [reference, ADMIN, approve, credited, note]).catch((e) => ({ error: e.message }));
const coin = async (u) => (await one("select balance_cents::int b, pending_cents::int p from ai_product_balances where user_id = $1 and product = 'frenz_coin'", [u])) ?? { b: 0, p: 0 };
const claim = (reference) => one("select status, tx_hash, credited_cents::int cr, reviewed_by, review_note from crypto_deposit_claims where reference = $1", [reference]);
const TX = (n) => n.toString(16).padStart(64, "a");
const A = U(1), B = U(2), C = U(3), D = U(4), E = U(5);
const ADMIN = U(20);

// ── opening ──
const r1 = ref();
const o1 = await begin(A, r1, 2500, "cx-deposit-0001");
ok(o1?.ok === true, "a crypto deposit opens");
const a1 = await one("select provider, purpose, status, amount_cents::int c, provider_amount::int pa, provider_currency pc, metadata from ai_topup_attempts where reference = $1", [r1]);
ok(a1?.provider === "crypto" && a1.purpose === "coin_deposit" && a1.status === "pending" && a1.c === 2500 && a1.pa === 2500 && a1.pc === "USDT", "as an ordinary coin-deposit attempt: provider crypto, $25.00, 25.00 USDT");
ok(a1?.metadata?.crypto?.address === TRON && a1.metadata.crypto.chain === "TRON" && a1.metadata.coin.holdHours === 1, "the attempt pins the address shown, the chain and the deposit hold");
ok((await claim(r1))?.status === "awaiting_payment", "its claim waits for the member's payment");
ok((await coin(A)).b === 0, "nothing is credited when it opens");
ok((await begin(A, r1, 2500, "cx-deposit-0001"))?.reason === "existing", "a replay of the same request is the same deposit");
ok((await begin(A, ref(), 9999, "cx-deposit-0001"))?.reason === "idempotency_conflict", "the same request key for another amount is refused");
ok((await begin(A, ref(), 1000, "cx-deposit-0002"))?.reason === "open", "one open crypto deposit per member");
ok((await begin(B, ref(), 50, "cx-deposit-0003"))?.reason === "amount_out_of_range", "the deposit limits apply");
ok((await begin(B, ref(), 1000, "cx-deposit-0004", { rules: { ...DEP, enabled: false } }))?.reason === "disabled", "deposits switched off: refused");
ok((await begin(B, "frenz_coin_dep_00000000-0000-4000-8000-000000000999", 1000, "cx-deposit-0005"))?.reason === "invalid", "a reference that isn't a crypto one is refused");
ok((await begin(B, ref(), 1000, "cx-deposit-0006", { chain: "DOGE" }))?.reason === "invalid", "an unknown chain is refused");
ok((await begin(B, ref(), 1000, "cx-deposit-0007", { asset: "BTC" }))?.reason === "invalid", "a coin that isn't a supported stablecoin is refused");
await db.exec(`update profiles set is_suspended = true where id = '${E}'`);
ok((await begin(E, ref(), 1000, "cx-deposit-0008"))?.reason === "suspended", "a suspended member can't open one");

// ── the transaction hash ──
ok((await submit(B, r1, TX(1)))?.reason === "not_found", "another member can't submit a hash on your claim");
ok((await submit(A, r1, "not a hash!"))?.reason === "invalid", "a malformed hash is refused");
const s1 = await submit(A, r1, TX(1));
ok(s1?.ok === true && (await claim(r1))?.status === "submitted", "the member's hash moves the claim to the admin");
ok((await one("select status from ai_topup_attempts where reference = $1", [r1]))?.status === "verification_required", "the attempt shows it is waiting for verification");
ok((await submit(A, r1, TX(1)))?.duplicate === true, "submitting the same hash again changes nothing");
ok((await submit(A, r1, TX(2)))?.ok === true && (await claim(r1))?.tx_hash === TX(2), "the hash can be corrected before the admin decides");

const r2 = ref();
await begin(B, r2, 2500, "cx-deposit-0010");
ok((await submit(B, r2, TX(2)))?.reason === "tx_used", "a transaction already claimed on that chain is refused for anyone else");
const r3 = ref();
await begin(C, r3, 2500, "cx-deposit-0011", { rail: "usdt_bep20", chain: "BSC", address: BSC });
ok((await submit(C, r3, TX(2)))?.ok === true, "the same hash on ANOTHER chain is a different transaction");

// ── approval ──
ok((await coin(A)).b === 0, "still nothing credited while waiting for the admin");
const ap = await review(r1, true);
ok(ap?.ok === true && ap.status === "approved" && Number(ap.credited) === 2500, "an admin approves it");
const cA = await coin(A);
ok(cA.b === 2500 && cA.p === 2500, "the coins land through the normal deposit: on the admin's hold");
const d1 = await one("select provider, paid_minor::int pm, paid_currency pc, charge_id, status from coin_deposits where reference = $1", [r1]);
ok(d1?.provider === "crypto" && d1.pm === 2500 && d1.pc === "USDT" && d1.charge_id === TX(2) && d1.status === "held", "the settled deposit records crypto, 25.00 USDT and the transaction");
ok((await review(r1, true))?.duplicate === true && (await coin(A)).b === 2500, "approving twice credits once");
ok((await review(r1, false, null, "changed my mind"))?.reason === "not_reviewable", "an approved deposit can't be rejected afterwards");
ok((await claim(r1))?.reviewed_by === ADMIN, "the reviewer is recorded");
ok(!!(await one("select 1 x from financial_audit_log where action = 'crypto_deposit_approved' and reference = $1 and actor_id = $2", [r1, ADMIN])), "the approval is in the financial audit log");
ok((await submit(A, r1, TX(3)))?.reason === "not_open", "the hash can't change after the decision");

// ── a different amount arrived ──
ok((await review(r3, true, 2400, null))?.reason === "note_required", "crediting a different amount needs a note");
ok((await review(r3, true, 10_000_000, "too much"))?.reason === "amount_out_of_range", "never more than the deposit limit");
const ap3 = await review(r3, true, 2400, "exchange took a 1 USDT fee");
ok(ap3?.ok === true && Number(ap3.credited) === 2400 && (await coin(C)).b === 2400, "the amount actually received is what is credited");
ok(!!(await one("select 1 x from financial_audit_log where action = 'crypto_deposit_amount_adjusted' and reference = $1", [r3])), "the adjustment is audited");

// ── rejection ──
const r4 = ref();
await begin(D, r4, 1000, "cx-deposit-0012");
await submit(D, r4, TX(4));
ok((await review(r4, false, null, ""))?.reason === "note_required", "a rejection needs a reason");
const rj = await review(r4, false, null, "no such transaction on Tronscan");
ok(rj?.ok === true && (await claim(r4))?.status === "rejected" && (await coin(D)).b === 0, "a rejection credits nothing");
ok((await one("select status from ai_topup_attempts where reference = $1", [r4]))?.status === "failed", "its attempt is closed");
const r5 = ref();
await begin(B, r5, 1000, "cx-deposit-0013");
ok((await submit(D, r4, TX(5)))?.reason === "not_open", "a rejected claim takes no new hash");
const r6 = ref();
// B's first claim (r2, never paid) is closed so B can open another for this case
await db.exec(`update crypto_deposit_claims set status = 'expired' where reference = '${r2}'`);
await begin(B, r6, 1000, "cx-deposit-0014");
ok((await submit(B, r6, TX(4)))?.ok === true, "a rejected claim's hash is free again (the real sender can still claim it)");

// ── expiry ──
const r7 = ref();
await begin(D, r7, 1000, "cx-deposit-0015");
await db.exec(`update crypto_deposit_claims set expires_at = now() - interval '1 minute' where reference = '${r7}'`);
ok((await submit(D, r7, TX(7)))?.reason === "expired", "an unpaid claim past its time takes no hash");
ok((await claim(r7))?.status === "expired" && (await one("select status from ai_topup_attempts where reference = $1", [r7]))?.status === "failed", "it is closed, and its attempt too");
ok((await begin(D, ref(), 1000, "cx-deposit-0016"))?.ok === true, "and no longer blocks a new deposit");
const r8 = ref();
await begin(U(6), r8, 1000, "cx-deposit-0017");
await submit(U(6), r8, TX(8));
await db.exec(`update crypto_deposit_claims set expires_at = now() - interval '1 day' where reference = '${r8}'`);
await rpc("select expire_crypto_deposits(null)");
ok((await claim(r8))?.status === "submitted", "a claim with a hash never expires: the admin still decides it");

// ── the table's own rules ──
ok(!!(await throws("insert into crypto_deposit_claims (reference, user_id, rail, asset, chain, address, amount_cents, expires_at, status) values ('x1', $1, 'usdt_trc20', 'USDT', 'TRON', $2, 100, now(), 'approved')", [A, TRON])), "an approved claim without a hash and a credit is refused by the table");
ok(!!(await throws("insert into ai_topup_attempts (reference, user_id, provider, purpose, status, amount_cents, currency) values ('x2', $1, 'bitpay', 'coin_deposit', 'pending', 100, 'USD')", [A])), "the attempt ledger still refuses an unknown provider");

// ── service role only ──
const grants = await one(`select has_function_privilege('authenticated', 'public.begin_crypto_deposit(uuid, text, bigint, text, text, text, text, text, jsonb, integer)', 'execute') a,
  has_function_privilege('authenticated', 'public.review_crypto_deposit(text, uuid, boolean, bigint, text)', 'execute') b,
  has_function_privilege('anon', 'public.submit_crypto_deposit_tx(uuid, text, text)', 'execute') c,
  has_table_privilege('authenticated', 'public.crypto_deposit_claims', 'select') d`);
ok(grants && !grants.a && !grants.b && !grants.c && !grants.d, "no function or the table is reachable by a member or a visitor");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
