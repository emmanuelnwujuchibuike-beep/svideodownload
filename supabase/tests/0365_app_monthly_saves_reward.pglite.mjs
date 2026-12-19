// 0365 — the app's monthly save limit and the reward ad, in PGlite. Run from a folder where @electric-sql/pglite is
// installed:   node 0365_app_monthly_saves_reward.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-month       the count ignores the month               -> saves never come back
//   no-reward      the reward is never checked                -> free saves without an ad
//   reuse-reward   a reward pays for more files than it covered
//   expired        an expired reward still pays
//   other-user     another member's reward pays
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
let sql = readFileSync(`${dir}/0365_app_monthly_saves_reward.sql`, "utf8");
const mutate = (from, to) => { if (!sql.includes(from)) { console.log("mutant anchor missing:", from.slice(0, 80)); process.exit(3); } sql = sql.split(from).join(to); };
if (MUTANT === "no-month") mutate("where period = p_period and (user_id", "where (user_id");
if (MUTANT === "no-reward") mutate("if v_ok is null then", "if false then");
if (MUTANT === "reuse-reward") mutate("and used < items and", "and");
if (MUTANT === "reuse-reward") mutate("check (used <= items)", "check (true)");
if (MUTANT === "expired") mutate("and expires_at > now()", "");
if (MUTANT === "other-user") mutate("where id = p_reward and user_id = p_user and", "where id = p_reward and");

const db = new PGlite();
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const one = async (q, p = []) => (await db.query(q, p)).rows[0];
await db.exec(`create schema auth; create table auth.users (id uuid primary key);
  do $$ begin create role anon; create role authenticated; create role service_role; exception when others then null; end $$;`);
await db.exec(readFileSync(`${dir}/0359_app_free_saves.sql`, "utf8"));
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`insert into auth.users values ('${U(1)}'), ('${U(2)}'), ('${U(3)}')`);
// a save from before 0365 — must be backfilled into its own month
await db.exec(`insert into public.app_free_saves (user_id, device_hash, subject_hash, created_at) values ('${U(3)}', null, 'subject_hash_old_000', '2026-11-20T10:00:00Z')`);
await db.exec(sql);
await db.exec(sql);
ok(true, "0365 applies twice");
ok((await one(`select period from public.app_free_saves where subject_hash = 'subject_hash_old_000'`))?.period === "2026-11", "old saves are backfilled into their month");

const claim = async (user, device, subject, period, reward = null, required = false, limit = 3) =>
  Object.values((await one(`select public.claim_app_save_monthly($1, $2, $3, $4, $5, $6, $7)`, [user, device, subject, limit, period, reward, required])) ?? {})[0];
const S = (n) => `subject_hash_${String(n).padStart(6, "0")}`;
const PHONE = "device_hash_phone_aaaaaaaaaa";
const reward = async (user, items, { granted = true, expired = false } = {}) =>
  (await one(`insert into public.app_reward_sessions (user_id, items, status, source, granted_at, expires_at)
    values ($1, $2, $3, 'campaign', now(), now() + $4::interval) returning id`, [user, items, granted ? "granted" : "started", expired ? "-1 minute" : "30 minutes"])).id;

// month limit (no ad)
for (let i = 1; i <= 3; i++) ok((await claim(U(1), PHONE, S(i), "2026-12"))?.ok === true, `December save ${i} of 3`);
ok((await claim(U(1), PHONE, S(4), "2026-12"))?.reason === "used_up", "🔴 the 4th save this month is refused");
const again = await claim(U(1), PHONE, S(2), "2026-12");
ok(again?.ok === true && again.already === true, "the same save retried this month is not a second save");
ok((await claim(U(2), PHONE, S(5), "2026-12"))?.reason === "used_up", "a new account on the same phone shares the month's count");
ok((await claim(U(1), PHONE, S(6), "2027-01"))?.ok === true, "🔴 saves come back next month");
ok((await claim(U(1), PHONE, S(2), "2027-01"))?.already !== true, "the same link next month is a new save");
ok((await claim(U(1), PHONE, S(7), "2026-12", null, false, 0))?.reason === "used_up", "a limit of 0 saves nothing");

// reward ad
ok((await claim(U(3), null, S(10), "2027-02", null, true))?.reason === "reward_required", "🔴 no reward: refused when an ad is required");
const unGranted = await reward(U(3), 2, { granted: false });
ok((await claim(U(3), null, S(10), "2027-02", unGranted, true))?.reason === "reward_required", "a started (not watched) reward doesn't pay");
const r2 = await reward(U(3), 2);
ok((await claim(U(3), null, S(10), "2027-02", r2, true))?.ok === true, "a watched reward pays for file 1");
ok((await claim(U(3), null, S(11), "2027-02", r2, true))?.ok === true, "…and file 2");
ok((await claim(U(3), null, S(12), "2027-02", r2, true))?.reason === "reward_required", "🔴 a reward pays for no more files than it covered");
ok((await claim(U(3), null, S(10), "2027-02", null, true))?.already === true, "a retry needs no second ad");
const old = await reward(U(3), 5, { expired: true });
ok((await claim(U(3), null, S(13), "2027-03", old, true))?.reason === "reward_required", "🔴 an expired reward doesn't pay");
const theirs = await reward(U(2), 5);
ok((await claim(U(3), null, S(14), "2027-03", theirs, true))?.reason === "reward_required", "🔴 another member's reward doesn't pay");
const r9 = await reward(U(3), 5);
ok((await claim(U(3), null, S(15), "2027-04", r9, true, 1))?.ok === true && (await claim(U(3), null, S(16), "2027-04", r9, true, 1))?.reason === "used_up", "the month's limit still holds with a reward");
ok((await one(`select used from public.app_reward_sessions where id = $1`, [r9])).used === 1, "a refusal for the limit spends no ad");
ok((await claim(U(3), null, "short", "2027-04"))?.reason === "invalid" && (await claim(U(3), null, S(1), "27-4"))?.reason === "invalid", "teeth: malformed input is refused");

const g = await one(`select has_function_privilege('authenticated', 'public.claim_app_save_monthly(uuid, text, text, integer, text, uuid, boolean)', 'execute') as a,
  has_function_privilege('anon', 'public.claim_app_save_monthly(uuid, text, text, integer, text, uuid, boolean)', 'execute') as b,
  has_function_privilege('service_role', 'public.claim_app_save_monthly(uuid, text, text, integer, text, uuid, boolean)', 'execute') as c,
  has_table_privilege('authenticated', 'public.app_reward_sessions', 'select') as d`);
ok(!g.a && !g.b && g.c && !g.d, "only the service role may claim or read rewards");

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nall passed${MUTANT ? ` — but mutant ${MUTANT} should have failed` : ""}`);
process.exit(MUTANT ? (failures ? 0 : 1) : failures ? 1 : 0);
