// 0359 — free app saves (Pro, or 5 per account AND phone) in PGlite. Run from a folder where @electric-sql/pglite
// is installed:   node 0359_app_free_saves.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-device      the count ignores the phone            -> a new account on the same phone gets 5 more
//   no-retry       the same save retried counts again      -> a dropped download spends two
//   no-limit       the limit is never checked              -> unlimited free saves
//   cascade        deleting the account deletes its saves  -> delete-and-sign-up refills the phone
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
let sql = readFileSync(`${dir}/0359_app_free_saves.sql`, "utf8");
const mutate = (from, to) => { if (!sql.includes(from)) { console.log("mutant anchor missing:", from.slice(0, 80)); process.exit(3); } sql = sql.split(from).join(to); };
if (MUTANT === "no-device") mutate("where user_id = p_user or (p_device is not null and device_hash = p_device)", "where user_id = p_user");
if (MUTANT === "no-retry") mutate("if exists (select 1 from public.app_free_saves where user_id = p_user and subject_hash = p_subject) then", "if false then");
if (MUTANT === "no-retry") mutate("create unique index if not exists app_free_saves_subject_uidx", "create index if not exists app_free_saves_subject_uidx");
if (MUTANT === "no-limit") mutate("if v_used >= p_limit then", "if false then");
if (MUTANT === "cascade") mutate("on delete set null", "on delete cascade");

const db = new PGlite();
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const one = async (q, p = []) => (await db.query(q, p)).rows[0];
await db.exec(`create schema auth; create table auth.users (id uuid primary key);
  do $$ begin create role anon; create role authenticated; create role service_role; exception when others then null; end $$;`);
await db.exec(sql);
await db.exec(sql);
ok(true, "0359 applies twice");
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
await db.exec(`insert into auth.users values ('${U(1)}'), ('${U(2)}'), ('${U(3)}'), ('${U(4)}')`);
const claim = async (user, device, subject) => Object.values((await one(`select public.claim_app_free_save($1, $2, $3, 5)`, [user, device, subject])) ?? {})[0];
const S = (n) => `subject_hash_${String(n).padStart(6, "0")}`;
const PHONE = "device_hash_phone_aaaaaaaaaa";

for (let i = 1; i <= 5; i++) ok((await claim(U(1), PHONE, S(i)))?.ok === true, `free save ${i} of 5`);
ok((await claim(U(1), PHONE, S(6)))?.reason === "used_up", "🔴 the 6th free save is refused");
const again = await claim(U(1), PHONE, S(3));
ok(again?.ok === true && again.already === true, "🔴 the same save retried is not a second save");
ok((await claim(U(2), PHONE, S(7)))?.reason === "used_up", "🔴 a new account on the same phone shares the phone's count");
ok((await claim(U(1), "device_hash_phone_bbbbbbbbbb", S(8)))?.reason === "used_up", "the same account on a new phone shares the account's count");
ok((await claim(U(3), "device_hash_phone_cccccccccc", S(9)))?.ok === true, "another account on another phone has its own 5");
ok((await claim(U(4), null, S(10)))?.ok === true, "no device id: counted per account only");
await db.exec(`delete from auth.users where id = '${U(1)}'`);
ok((await claim(U(2), PHONE, S(11)))?.reason === "used_up", "🔴 deleting the account does not refill the phone");
ok((await claim(U(4), null, "short"))?.reason === "invalid", "teeth: a malformed subject is refused");
const g = await one(`select has_function_privilege('authenticated', 'public.claim_app_free_save(uuid, text, text, integer)', 'execute') as a, has_function_privilege('anon', 'public.claim_app_free_save(uuid, text, text, integer)', 'execute') as b, has_function_privilege('service_role', 'public.claim_app_free_save(uuid, text, text, integer)', 'execute') as c, has_table_privilege('authenticated', 'public.app_free_saves', 'select') as d`);
ok(!g.a && !g.b && g.c && !g.d, "only the service role may claim or read free saves");

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nall passed${MUTANT ? ` — but mutant ${MUTANT} should have failed` : ""}`);
process.exit(MUTANT ? (failures ? 0 : 1) : failures ? 1 : 0);
