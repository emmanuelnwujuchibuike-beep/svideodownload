// 0324 — guarded manual Frenz Coin deduction, against the REAL functions in PGlite.
//   node 0324_admin_coin_deductions.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds the wallet, applies 0278, 0279, 0301 and 0324 twice each, then drives the deduction door: refused while locked or
// with a wrong PIN, taken once per reference, capped, never from oneself, never more than available, append-only, and the
// reason stays off the member's ledger row.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-session   admin_deduct_coin_wallet skips the unlocked-session check   -> a PIN alone takes coins
//   no-pin       admin_deduct_coin_wallet skips the PIN check                -> a session alone takes coins
//   leak-reason  the ledger note carries the reason                          -> a fraud note reaches the member's export
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { coinMigration, migration, split, STUB, U, walletStatements } from "./credit_wallet.shared.mjs";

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
const file = (name) => () => split(readFileSync(`${dir}/${name}`, "utf8"));

await run(split(STUB));
await run(walletStatements(dir));
for (const m of [migration, coinMigration, file("0301_admin_dashboard_lock.sql"), file("0324_admin_coin_deductions.sql")]) { await run(m(dir)); await run(m(dir)); }
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 5) g`);
await db.exec(`insert into public.profiles (id) select id from auth.users`);

const fnBody = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutate = async (name, from, to) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant on ${name} did not apply`); await db.exec(m); };
if (MUTANT === "no-session") await mutate("admin_deduct_coin_wallet", "if coalesce(public.admin_lock_session_stage(p_admin, p_session, p_token_hash), '') <> 'unlocked' then", "if false then");
if (MUTANT === "no-pin") await mutate("admin_deduct_coin_wallet", "if public.admin_lock_check(p_admin, p_attempt, 'fund', 'pin', p_pin_key, null) <> 'ok' then", "if false then");
if (MUTANT === "leak-reason") await mutate("admin_deduct_coin_wallet", "'Manual deduction'", "btrim(p_reason)");

const PARAMS = JSON.stringify({ algorithm: "scrypt", N: 32768, r: 8, p: 1, keylen: 32, pepper: "v1" });
const A = U(1); // the admin
const M = U(3); // a member
const hx = () => randomBytes(32).toString("hex");
const salt = () => randomBytes(16).toString("hex");
const ref = () => `ref_${randomBytes(12).toString("hex")}`;
const keys = { pw: hx(), pin: hx() };
const begin = (u, purpose) => rpc("select admin_lock_begin($1, $2)", [u, purpose]);
const unlockRow = (u) => db.query("update admin_lock_credentials set locked_until = null, failed_attempts = 0 where user_id = $1", [u]);
const coin = async (u) => (await one("select balance_cents::int b from ai_product_balances where user_id = $1 and product = 'frenz_coin'", [u]))?.b ?? 0;

const link = hx();
await rpc("select admin_lock_issue_link($1, 'setup', decode($2, 'hex'))", [A, link]);
await rpc("select admin_lock_setup($1, decode($2, 'hex'), decode($3, 'hex'), decode($4, 'hex'), decode($5, 'hex'), decode($6, 'hex'), $7::jsonb)", [A, link, keys.pw, salt(), keys.pin, salt(), PARAMS]);
const tok = hx();
const a1 = await begin(A, "password");
const pw = await rpc("select admin_lock_check_password($1, $2, decode($3, 'hex'), decode($4, 'hex'))", [A, a1.attempt_id, keys.pw, tok]);
const a2 = await begin(A, "pin");
const pn = await rpc("select admin_lock_check_pin($1, $2, decode($3, 'hex'), $4, decode($5, 'hex'))", [A, a2.attempt_id, keys.pin, pw.session_id, tok]);
ok(!!pn?.ok, "the dashboard is unlocked");
const S = { session: pw.session_id, tok };

const fund = async (account, cents) => { const a = await begin(A, "fund"); return rpc("select admin_fund_coin_wallet($1, $2, decode($3, 'hex'), $4, decode($5, 'hex'), $6, $7, $8, $9)", [A, S.session, S.tok, a.attempt_id, keys.pin, account, cents, "Test funding", ref()]); };
const deduct = async (s, pin, account, cents, category, reason, reference, admin = A) => {
  const a = await begin(admin, "fund");
  if (!a?.ok) return { ok: false, reason: `begin:${a?.reason}` };
  return rpc("select admin_deduct_coin_wallet($1, $2, decode($3, 'hex'), $4, decode($5, 'hex'), $6, $7, $8, $9, $10)", [admin, s.session, s.tok, a.attempt_id, pin, account, cents, category, reason, reference]);
};

// ── access ──
for (const role of ["anon", "authenticated"]) {
  ok(!(await one(`select has_function_privilege('${role}', 'public.admin_deduct_coin_wallet(uuid, uuid, bytea, uuid, bytea, text, bigint, text, text, text)', 'execute') v`)).v, `${role} cannot call the deduction door`);
  ok(!(await one(`select has_table_privilege('${role}', 'public.admin_coin_deductions', 'select') v`)).v, `${role} cannot read deductions`);
}
ok(!(await one("select has_table_privilege('service_role', 'public.admin_coin_deductions', 'insert') v")).v, "the service role cannot write a deduction row");

// ── the door ──
const acct = await rpc("select ensure_wallet_number($1)", [M]);
const adminAcct = await rpc("select ensure_wallet_number($1)", [A]);
for (let i = 0; i < 5; i++) await fund(acct, 100000);
const start = await coin(M);
ok(start === 500000, "the member starts funded");
const REF = ref();
const WHY = "Stolen card deposits";
let r = await deduct({ session: S.session, tok: hx() }, keys.pin, acct, 5000, "fraud", WHY, ref());
ok(r.ok === false && r.reason === "locked", "refused without this browser's unlocked session");
r = await deduct(S, hx(), acct, 5000, "fraud", WHY, ref());
ok(r.ok === false && r.reason === "authorization_failed", "refused with a wrong PIN");
ok((await coin(M)) === start, "a refused deduction takes nothing");
await unlockRow(A);
r = await deduct(S, keys.pin, acct, 5000, "fraud", WHY, REF);
ok(r.ok === true && (await coin(M)) === start - 5000, "an unlocked session and the right PIN take exactly the amount");
r = await deduct(S, keys.pin, acct, 5000, "fraud", WHY, REF);
ok(r.ok === true && r.duplicate === true && (await coin(M)) === start - 5000, "a replay takes nothing twice");
ok((await deduct(S, keys.pin, acct, 6000, "fraud", WHY, REF)).reason === "idempotency_conflict", "the same reference with another amount is refused");
ok((await deduct(S, keys.pin, acct, 100001, "fraud", WHY, ref())).reason === "invalid", "capped at $1,000 each");
ok((await deduct(S, keys.pin, acct, 5000, "because", WHY, ref())).reason === "invalid", "an unknown category is refused");
ok((await deduct(S, keys.pin, acct, 5000, "other", "abc", ref())).reason === "invalid", "a real reason is required");
// each begin counts as an attempt until a PIN check clears it, and the refusals above never reach the check
await unlockRow(A);
ok((await deduct(S, keys.pin, adminAcct, 5000, "other", WHY, ref())).reason === "self", "an admin cannot deduct from their own wallet");
ok((await deduct(S, keys.pin, "0000000000", 5000, "other", WHY, ref())).reason === "no_recipient", "an unknown wallet number is refused");
ok((await deduct(S, keys.pin, acct, 3000, "plan_usage", "Plan usage owed", ref())).ok === true, "plan usage is a category");

// ── a wallet can't go below what it has ──
const B = U(4);
const small = await rpc("select ensure_wallet_number($1)", [B]);
const smallStart = await coin(B);
r = await deduct(S, keys.pin, small, smallStart + 100, "other", "More than it holds", ref());
ok(r.ok === false && r.reason === "insufficient" && Number(r.available) === smallStart, "never more than is available, and the answer says how much is");
ok((await coin(B)) === smallStart, "that refusal took nothing");

// ── records ──
const row = await one("select id, ledger_id from admin_coin_deductions where reference = $1", [REF]);
const led = await one("select delta_cents::int d, note, kind, actor_admin_id a from ai_product_ledger where id = $1", [row.ledger_id]);
ok(led.d === -5000 && led.kind === "adjustment" && led.a === A, "it points at a negative ledger row signed by the admin");
ok(!String(led.note).includes(WHY), "the member's ledger row doesn't carry the reason");
ok(!!(await throws("update admin_coin_deductions set amount_cents = 1 where reference = $1", [REF])), "a deduction record cannot be rewritten");
ok(!!(await throws("delete from admin_coin_deductions where reference = $1", [REF])), "a deduction record cannot be deleted");
ok(!!(await throws("update ai_product_ledger set delta_cents = 1 where id = $1", [row.ledger_id])), "its ledger row cannot be rewritten");
ok(!!(await one("select 1 from financial_audit_log where action = 'admin_coin_deduction' and reference = $1 and details ->> 'reason' = $2", [`admin-deduct:${REF}`, WHY])), "the reason is in the audit log");
const leak = JSON.stringify(await q("select details from financial_audit_log"));
ok(![keys.pin, keys.pw].some((k) => leak.includes(k)), "no password or PIN key appears in the audit trail");

// ── the daily cap, counted apart from fundings ──
for (let i = 0; i < 4; i++) await deduct(S, keys.pin, acct, 100000, "other", "Daily cap fill", ref());
ok((await deduct(S, keys.pin, acct, 100000, "other", "Over the cap", ref())).reason === "daily_cap", "an admin deducts at most $5,000 in 24 hours");

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
