// 0354 (Private History, owner 2026-12-15) — the History PIN, the unlock session and the hidden rows, against the REAL
// functions and policies in PGlite.
//   node 0354_private_history.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Builds `downloads` with its 0001 owner policies, applies 0354 twice, then drives: a browser (authenticated) never sees,
// makes, unmakes, edits or deletes a private row, and Clear history leaves it; nobody but the service role reaches the
// PIN functions, and nobody at all reads the PIN tables; the counted single-use attempt; a wrong key, the lockout, and
// its growth; the unlock session (token hash, owner, expiry, sliding, Lock, Lock everywhere); change; the emailed reset
// (expiry, single use, tries) ending every session.
//
// The "key" is 32 random bytes standing in for scrypt(HMAC(pepper, PIN), salt): the database only compares bytes, and
// lib/private-history/server.test.ts pins the derivation.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   leak-select       the select policy forgets `not is_private`          -> normal History shows private rows
//   pins-readable     the PIN tables are granted to signed-in browsers     -> a browser reads PIN hashes and reset codes
// (no mutant weakens the UPDATE policy alone: Postgres also holds an UPDATE with a WHERE to the SELECT policy, on the old
//  AND the new row, so the select policy blocks hiding and un-hiding by itself and the update policy is a second layer)
//   no-count          begin_history_pin_attempt stops counting            -> unlimited guesses
//   reusable-attempt  history_pin_check accepts a consumed attempt        -> one PIN entry unlocks twice
//   reset-keeps       a PIN reset leaves the unlock sessions live         -> a stolen unlocked browser survives a reset
//   any-token         the session check ignores the token hash            -> a guessed session id unlocks
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { split, STUB, U } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const db = new PGlite();
const run = async (stmts) => { for (const s of stmts) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const rpc = async (sql, params = []) => Object.values((await one(sql, params)) ?? {})[0];

// ── the world: auth + downloads exactly as 0001 left it (table shape trimmed to what 0354 touches) ──
await run(split(STUB));
await run([
  `create table public.downloads (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id) on delete set null, source_url text not null, platform text not null, title text, thumbnail text, format text, is_favorite boolean not null default false, created_at timestamptz not null default now())`,
  `alter table public.downloads enable row level security`,
  `grant select, insert, update, delete on public.downloads to authenticated`,
  `grant all on public.downloads to service_role`,
]);
await run(split(readFileSync(`${dir}/0001_init.sql`, "utf8")).filter((s) => /on public\.downloads/.test(s) && /policy "downloads owner/.test(s)));
const m0354 = split(readFileSync(`${dir}/0354_private_history.sql`, "utf8"));
await run(m0354);
await run(m0354); // twice: every statement is re-runnable
await db.exec(`insert into auth.users (id, email, email_confirmed_at) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@t.test', now() from generate_series(1, 20) g`);
await db.exec(`update auth.users set email_confirmed_at = null where id = '${U(20)}'`);

// ── mutants ──
const fnBody = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutate = async (name, from, to) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant on ${name} did not apply`); await db.exec(m); };
if (MUTANT === "leak-select") await db.exec(`drop policy "downloads owner select" on public.downloads; create policy "downloads owner select" on public.downloads for select using (auth.uid() = user_id or public.is_admin())`);
if (MUTANT === "pins-readable") await db.exec(`grant select on public.history_pins, public.history_pin_resets to authenticated`);
if (MUTANT === "no-count") await mutate("begin_history_pin_attempt", "update public.history_pins set failed_attempts = failed_attempts + 1, updated_at = now() where user_id = p_user;", "");
if (MUTANT === "reusable-attempt") await mutate("history_pin_check", "and purpose = p_purpose and consumed_at is null and expires_at > now()", "and purpose = p_purpose and expires_at > now()");
if (MUTANT === "reset-keeps") await mutate("complete_history_pin_reset", "update public.history_private_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;", "");
if (MUTANT === "any-token") await mutate("private_history_session", "or v_s.token_hash <> p_token_hash ", "");

const A = U(1), B = U(2), NOCONF = U(20);
const POLICY = JSON.stringify({ maxAttempts: 5, lockMinutes: 15, resetTtlMinutes: 10, resetMaxPerHour: 3, resetCodeMaxAttempts: 5 });
const PARAMS = JSON.stringify({ algorithm: "scrypt", N: 32768, r: 8, p: 1, keylen: 32, pepper: "v1" });
const hex32 = () => randomBytes(32).toString("hex");
const keys = {};

// ── 1. the rows: a browser never reaches a private one ──
const row = async (user, url, priv = false) => (await one("insert into downloads (user_id, source_url, platform, title, is_private, private_since) values ($1, $2, 'tiktok', $3, $4, case when $4 then now() end) returning id", [user, url, `t-${url}`, priv])).id;
const pubA = await row(A, "https://x.test/public-a");
const privA = await row(A, "https://x.test/secret-a", true);
const pubB = await row(B, "https://x.test/public-b");
const as = async (user, fn) => {
  await db.exec(`set role authenticated; select set_config('test.uid', '${user}', false)`);
  try { return await fn(); } catch (e) { return { error: e.message }; } finally { await db.exec("reset role; select set_config('test.uid', '', false)"); }
};
const seen = await as(A, () => q("select id, source_url from downloads"));
ok(Array.isArray(seen) && seen.length === 1 && seen[0].id === pubA, "🔴 normal History (the browser read) returns the member's normal row and never the private one");
ok((await as(A, () => q("select id from downloads where source_url like '%secret%'"))).length === 0, "🔴 searching History for the private item finds nothing");
ok((await as(A, () => q("select id from downloads where id = $1", [privA]))).length === 0, "🔴 the private row is unreachable even by its exact id (a direct link)");
ok((await as(B, () => q("select id from downloads"))).every((r) => r.id === pubB), "another member sees only their own rows");
await as(A, () => q("update downloads set is_private = true where id = $1", [pubA])); // no RETURNING: the way supabase-js updates
ok((await one("select is_private from downloads where id = $1", [pubA])).is_private === false, "the browser can't make a row private by itself (only the PIN-checked server can)");
const unhide = await as(A, () => q("update downloads set is_private = false where id = $1 returning id", [privA]));
ok(!!unhide.error || unhide.length === 0, "🔴 the browser can't make a private row normal again without the PIN");
const retitle = await as(A, () => q("update downloads set title = 'x' where id = $1 returning id", [privA]));
ok(!!retitle.error || retitle.length === 0, "the browser can't edit a private row");
const sneak = await as(A, () => q("insert into downloads (user_id, source_url, platform, is_private) values ($1, 'https://x.test/n', 'x', true) returning id", [A]));
ok(!!sneak.error, "the browser can't insert a private row");
await as(A, () => q("delete from downloads where user_id = $1", [A])); // Clear history
ok(!!(await one("select id from downloads where id = $1", [privA])) && !(await one("select id from downloads where id = $1", [pubA])), "🔴 Clear history removes the normal rows and leaves the private one");
ok((await one("select is_private from downloads where id = $1", [pubB])).is_private === false, "existing rows default to normal History (nothing changes for anyone who never uses Private)");

// ── 2. who may touch what ──
for (const t of ["history_pins", "history_pin_attempts", "history_pin_resets", "history_private_sessions"]) {
  const r = await one(`select has_table_privilege('anon', 'public.${t}', 'select') a, has_table_privilege('authenticated', 'public.${t}', 'select') b, has_table_privilege('service_role', 'public.${t}', 'select') s, (select relrowsecurity from pg_class where relname = '${t}') rls`);
  ok(!r.a && !r.b && !r.s && r.rls, `${t}: unreadable by every API role (service role included), RLS on`);
}
const priv = async (role, fn) => (await one(`select has_function_privilege('${role}', 'public.${fn}', 'execute') x`)).x;
for (const f of ["history_pin_status(uuid)", "set_history_pin(uuid, bytea, bytea, jsonb)", "begin_history_pin_attempt(uuid, text, jsonb)", "unlock_private_history(uuid, uuid, bytea, bytea, jsonb)", "private_history_session(uuid, uuid, bytea)", "lock_private_history(uuid, uuid)", "revoke_private_history_session(uuid)", "set_history_private_timeout(uuid, integer)", "change_history_pin(uuid, uuid, bytea, bytea, bytea, jsonb, jsonb)", "request_history_pin_reset(uuid, bytea, jsonb)", "complete_history_pin_reset(uuid, bytea, bytea, bytea, jsonb, jsonb)"]) {
  ok((await priv("service_role", f)) && !(await priv("authenticated", f)) && !(await priv("anon", f)), `${f.split("(")[0]}: service role only`);
}
ok(!(await priv("service_role", "history_pin_check(uuid, uuid, bytea, text, jsonb)")) && !(await priv("authenticated", "history_pin_check(uuid, uuid, bytea, text, jsonb)")), "the check itself is internal: nobody calls it directly");

// ── 3. the PIN ──
const setPin = async (u, k = hex32()) => { keys[u] = k; return rpc("select set_history_pin($1, decode($2, 'hex'), decode($3, 'hex'), $4::jsonb)", [u, k, randomBytes(16).toString("hex"), PARAMS]); };
const status = (u) => rpc("select history_pin_status($1)", [u]);
const begin = (u, purpose = "unlock") => rpc("select begin_history_pin_attempt($1, $2, $3::jsonb)", [u, purpose, POLICY]);
const unlockWith = async (u, k, tokenHash = hex32()) => {
  const a = await begin(u);
  if (!a?.ok) return { ok: false, reason: `begin:${a?.reason}` };
  const r = await rpc("select unlock_private_history($1, $2, decode($3, 'hex'), decode($4, 'hex'), $5::jsonb)", [u, a.attempt_id, k, tokenHash, POLICY]);
  return { ...r, tokenHash, attempt: a.attempt_id };
};
const session = (u, s, th) => rpc("select private_history_session($1, $2, decode($3, 'hex'))", [u, s, th]);
const clearLock = (u) => db.query("update history_pins set locked_until = now() - interval '1 second' where user_id = $1", [u]);

ok((await status(A)).set === false, "no PIN yet: status says so");
ok((await begin(A))?.reason === "no_pin", "no PIN: nothing to try");
ok((await setPin(A))?.ok === true && (await status(A)).set === true, "a PIN is created");
ok((await rpc("select set_history_pin($1, decode($2, 'hex'), decode($3, 'hex'), $4::jsonb)", [A, hex32(), randomBytes(16).toString("hex"), PARAMS]))?.reason === "exists", "a second create never replaces the PIN (that's Change or Forgot)");
ok((await rpc("select set_history_pin($1, decode($2, 'hex'), decode($3, 'hex'), $4::jsonb)", [B, "00", randomBytes(16).toString("hex"), PARAMS]))?.ok === false, "a malformed hash is refused");

const good = await unlockWith(A, keys[A]);
ok(good.ok === true && !!good.session_id, "the right PIN opens an unlock session");
ok((await session(A, good.session_id, good.tokenHash))?.ok === true, "that browser's token is live");
ok((await session(A, good.session_id, hex32()))?.ok !== true, "🔴 the session id alone (any other token) does not unlock");
ok((await session(B, good.session_id, good.tokenHash))?.ok !== true, "another member can't use it");
const replay = await rpc("select unlock_private_history($1, $2, decode($3, 'hex'), decode($4, 'hex'), $5::jsonb)", [A, good.attempt, keys[A], hex32(), POLICY]);
ok(replay?.ok !== true, "🔴 one PIN entry unlocks once (the attempt is single use)");

// wrong PINs: counted, then a lock that grows
const bad = await unlockWith(A, hex32());
ok(bad.ok === false && bad.reason === "failed", "a wrong PIN is refused");
for (let i = 0; i < 4; i++) await unlockWith(A, hex32());
const sixth = await unlockWith(A, keys[A]);
ok(sixth.ok === false && /locked/.test(sixth.reason), "🔴 after 5 wrong PINs even the right one is refused (locked)");
ok(!!(await status(A)).locked_until, "the status shows until when");
const lock1 = await one("select lock_count, locked_until from history_pins where user_id = $1", [A]);
await clearLock(A);
for (let i = 0; i < 6; i++) await unlockWith(A, hex32());
const lock2 = await one("select lock_count, locked_until from history_pins where user_id = $1", [A]);
ok(lock2.lock_count > lock1.lock_count && new Date(lock2.locked_until) - Date.now() > new Date(lock1.locked_until) - Date.now() + 60_000, "a repeat lock lasts longer");
await clearLock(A);
const after = await unlockWith(A, keys[A]);
ok(after.ok === true && (await one("select failed_attempts, lock_count from history_pins where user_id = $1", [A])).failed_attempts === 0, "the right PIN after a lock clears the counters");

// session: expiry, sliding, Lock, Lock everywhere
await db.query("update history_private_sessions set expires_at = now() - interval '1 second' where id = $1", [after.session_id]);
ok((await session(A, after.session_id, after.tokenHash))?.ok !== true, "an expired session (inactivity) is locked");
const s1 = await unlockWith(A, keys[A]);
const s2 = await unlockWith(A, keys[A]);
const before = (await one("select expires_at from history_private_sessions where id = $1", [s1.session_id])).expires_at;
await db.query("update history_private_sessions set expires_at = now() + interval '30 seconds' where id = $1", [s1.session_id]);
await session(A, s1.session_id, s1.tokenHash);
ok(new Date((await one("select expires_at from history_private_sessions where id = $1", [s1.session_id])).expires_at) >= new Date(before) - 1000, "using it slides it forward by the timeout");
await rpc("select lock_private_history($1, $2)", [A, s1.session_id]);
ok((await session(A, s1.session_id, s1.tokenHash))?.ok !== true && (await session(A, s2.session_id, s2.tokenHash))?.ok === true, "Lock ends this browser's session only");
await rpc("select lock_private_history($1, null)", [A]);
ok((await session(A, s2.session_id, s2.tokenHash))?.ok !== true, "Lock everywhere (sign-out) ends every session");
const s3 = await unlockWith(A, keys[A]);
await rpc("select revoke_private_history_session($1)", [s3.session_id]);
ok((await session(A, s3.session_id, s3.tokenHash))?.ok !== true, "a signed-out browser ends its own session by the id in its cookie");

// timeout
ok((await rpc("select set_history_private_timeout($1, 61)", [A]))?.ok === false && (await rpc("select set_history_private_timeout($1, 15)", [A]))?.ok === true && (await status(A)).timeout_minutes === 15, "the inactivity timeout: 1-60 minutes, saved");

// change
const ca = await begin(A, "change");
const newKey = hex32();
ok((await rpc("select change_history_pin($1, $2, decode($3, 'hex'), decode($4, 'hex'), decode($5, 'hex'), $6::jsonb, $7::jsonb)", [A, ca.attempt_id, hex32(), newKey, randomBytes(16).toString("hex"), PARAMS, POLICY]))?.ok !== true, "Change refuses a wrong current PIN");
const cb = await begin(A, "change");
ok((await rpc("select change_history_pin($1, $2, decode($3, 'hex'), decode($4, 'hex'), decode($5, 'hex'), $6::jsonb, $7::jsonb)", [A, cb.attempt_id, keys[A], newKey, randomBytes(16).toString("hex"), PARAMS, POLICY]))?.ok === true, "Change with the current PIN sets the new one");
ok((await unlockWith(A, keys[A])).ok !== true && (await unlockWith(A, newKey)).ok === true, "after Change the old PIN fails and the new one works");
keys[A] = newKey;
const ua = await begin(A, "unlock");
ok((await rpc("select change_history_pin($1, $2, decode($3, 'hex'), decode($4, 'hex'), decode($5, 'hex'), $6::jsonb, $7::jsonb)", [A, ua.attempt_id, keys[A], hex32(), randomBytes(16).toString("hex"), PARAMS, POLICY]))?.ok !== true, "an unlock attempt can't be spent on a Change");

// forgot PIN: the emailed code
const live = await unlockWith(A, keys[A]);
const req = (u, h) => rpc("select request_history_pin_reset($1, decode($2, 'hex'), $3::jsonb)", [u, h, POLICY]);
const done = (u, h, k = hex32()) => rpc("select complete_history_pin_reset($1, decode($2, 'hex'), decode($3, 'hex'), decode($4, 'hex'), $5::jsonb, $6::jsonb)", [u, h, k, randomBytes(16).toString("hex"), PARAMS, POLICY]);
await setPin(NOCONF);
ok((await req(NOCONF, hex32()))?.issued === false, "no reset code for an unconfirmed email");
ok((await req(B, hex32()))?.issued === false, "no reset code without a PIN");
const c1 = hex32();
ok((await req(A, c1))?.issued === true, "a reset code is issued to the confirmed member");
const c2 = hex32();
await req(A, c2);
ok((await done(A, c1))?.ok !== true, "a newer code supersedes the older one");
ok((await done(A, hex32()))?.ok !== true, "a wrong code is refused");
const resetKey = hex32();
ok((await done(A, c2, resetKey))?.ok === true, "the right code sets a new PIN");
ok((await done(A, c2))?.ok !== true, "🔴 the code works once");
ok((await session(A, live.session_id, live.tokenHash))?.ok !== true, "🔴 a reset ends every unlock session");
ok((await unlockWith(A, resetKey)).ok === true, "the new PIN unlocks");
ok(!!(await one("select id from downloads where id = $1", [privA])), "nothing private is lost by a reset");
const c3 = hex32();
await req(A, c3);
ok((await req(A, hex32()))?.issued === false, "at most 3 codes an hour");
await db.query("update history_pin_resets set expires_at = now() - interval '1 second' where code_hash = decode($1, 'hex')", [c3]);
ok((await done(A, c3))?.ok !== true, "an expired code is refused");

ok((await q("select column_name from information_schema.columns where table_name in ('history_pins', 'history_pin_attempts', 'history_pin_resets', 'history_private_sessions')")).every((c) => !/plain|^pin$|^code$|^token$/.test(c.column_name)), "no table has a column for a plaintext PIN, code or token");

console.log(failures ? `\n${failures} FAILED` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
