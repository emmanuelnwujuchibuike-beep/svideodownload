// 0322 (Smart Notification Engine, Phase 1) — the campaign tables, the marketing consent columns and the restated
// notification type whitelist, against the REAL migration in PGlite. Run like the other suites (next to
// credit_wallet.shared.mjs, with @electric-sql/pglite installed):
//   node 0322_engagement_campaigns.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Pinned: the file survives the naive semicolon split the migration runner does (0186 lost a table to it) and has no
// dollar-quoted block; it applies twice; no existing or new member has a marketing answer invented for them (NULL = never answered);
// engagement_prefs is always an object; every campaign starts as draft; a send is claimed once per
// (campaign, member, channel, ref, anchor) and a different anchor is a new send; bad statuses, channels, reasons and
// attempt counts are refused; a deleted member takes their sends with them; every type 0283 allowed is still allowed,
// the four new ones are allowed and an unknown one is refused; neither table is readable by anon or authenticated.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-unique          the once-per-send unique key is dropped -> the same send claimed twice
//   marketing-on       marketing_email defaults to true         -> an answer invented for every member (D1 must stay policy, not data)
//   no-revoke          the revokes are dropped                  -> a signed-in browser reads the ledger
//   drop-coin-type     the restated list loses a 0283 type      -> coin notifications refused
import { readFileSync } from "node:fs";

import { PGlite } from "@electric-sql/pglite";

import { split, STUB, U } from "./credit_wallet.shared.mjs";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const FILE = "0322_engagement_campaigns.sql";
const db = new PGlite();
let failures = 0;
const ok = (c, m) => { if (!c) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const run = async (stmts) => { for (const s of stmts) { try { await db.exec(s); } catch (e) { console.log("SQL ERROR:", e.message, "\n", s.slice(0, 300)); process.exit(2); } } };
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];
const throws = async (sql, params = []) => { try { await db.query(sql, params); return null; } catch (e) { return e.message; } };

let sql = readFileSync(`${dir}/${FILE}`, "utf8");
if (MUTANT === "no-unique") sql = sql.replace(/\s*constraint notification_campaign_sends_once unique \(campaign_key, user_id, channel, ref, anchor\),/, "");
if (MUTANT === "marketing-on") sql = sql.replace("add column if not exists marketing_email boolean;", "add column if not exists marketing_email boolean default true;");
if (MUTANT === "no-revoke") sql = sql.replace(/revoke all on table [^\n]+\n/g, "");
if (MUTANT === "drop-coin-type") sql = sql.replace("'coin_transfer_received',", "");

// ── the file itself ─────────────────────────────────────────────────────────────────────────────────────────
// The runner splits on every semicolon, quoted or not, and a comment is no shelter: a stray one cuts a statement.
const naive = sql.split(";").map((s) => s.replace(/--[^\n]*/g, "").trim()).filter(Boolean);
const stmts = split(sql);
ok(naive.length === stmts.length, `a naive semicolon split finds the same ${stmts.length} statements (found ${naive.length})`);
ok(!sql.includes("$$"), "no dollar-quoted block (DDL after one is silently skipped)");
const commentQuotes = sql.split("\n").filter((l) => /--.*'/.test(l));
ok(commentQuotes.length === 0, `no apostrophe inside a comment (the splitter toggles on it): ${commentQuotes.join(" | ")}`);

// ── the schema it builds on ─────────────────────────────────────────────────────────────────────────────────
await run(split(STUB));
await run([
  "grant usage on schema auth to anon, authenticated, service_role",
  "alter default privileges in schema public grant all on tables to anon, authenticated, service_role",
  "grant all on all tables in schema public to anon, authenticated, service_role",
  ...split(readFileSync(`${dir}/0046_notification_settings.sql`, "utf8")),
  "alter table public.notification_settings add column if not exists optional_email boolean not null default true",
  "create table public.conversations (id uuid primary key default gen_random_uuid(), type text not null default 'direct', last_message_at timestamptz not null default now())",
  "alter table public.profiles add column created_at timestamptz not null default now()",
]);
// the constraint 0283 enforces today, so the restatement is checked against the real previous list
const prev = /notifications_type_chk check \(\s*type in \(([\s\S]*?)\)\s*\);/.exec(readFileSync(`${dir}/0283_frenz_coin_closeout.sql`, "utf8"))?.[1] ?? "";
const prevTypes = [...prev.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
ok(prevTypes.length > 60, `read 0283's type list (${prevTypes.length} types)`);

for (const u of [1, 2, 3]) await run([`insert into auth.users (id) values ('${U(u)}')`, `insert into public.profiles (id) values ('${U(u)}')`]);
// a member who already had a settings row before 0322
await run([`insert into public.notification_settings (user_id) values ('${U(1)}')`]);

await run(stmts);
await run(split(sql)); // twice: idempotent
await run(["grant all on all tables in schema public to service_role"]);

// ── marketing consent ───────────────────────────────────────────────────────────────────────────────────────
const before = await one(`select marketing_email, marketing_email_at, engagement_prefs from public.notification_settings where user_id = '${U(1)}'`);
ok(before.marketing_email === null, "an existing member gets NO stored marketing answer (NULL = never answered, D1 decides in code)");
ok(before.marketing_email_at === null, "and has no consent time");
ok(JSON.stringify(before.engagement_prefs) === "{}", "existing rows get empty engagement prefs (= both channels)");
await run([`insert into public.notification_settings (user_id) values ('${U(2)}')`]);
ok((await one(`select marketing_email from public.notification_settings where user_id = '${U(2)}'`)).marketing_email === null, "a new row stores no answer either");
ok(await throws(`update public.notification_settings set engagement_prefs = '[]'::jsonb where user_id = '${U(1)}'`), "engagement_prefs must be a JSON object");
ok(await throws(`update public.notification_settings set marketing_email_source = 'Not Valid!' where user_id = '${U(1)}'`), "a consent source must be a short snake_case code");
ok(!(await throws(`update public.notification_settings set marketing_email = true, marketing_email_at = now(), marketing_email_source = 'settings' where user_id = '${U(1)}'`)), "an explicit answer is stored with its time and source");

// ── campaigns ───────────────────────────────────────────────────────────────────────────────────────────────
ok(Number((await one("select count(*)::int as n from public.notification_campaigns")).n) === 0, "no campaign row is seeded: everything is off");
await run(["insert into public.notification_campaigns (key) values ('come_back_2d')"]);
const c = await one("select status, channels, local_window_start, local_window_end from public.notification_campaigns where key = 'come_back_2d'");
ok(c.status === "draft", "a new campaign starts as draft, never active");
ok(JSON.stringify(c.channels) === JSON.stringify(["push", "email"]), "both channels by default");
ok(c.local_window_start === 10 && c.local_window_end === 20, "sends only between 10:00 and 20:00 local by default");
ok(await throws("insert into public.notification_campaigns (key, status) values ('x_bad_status', 'live')"), "an unknown status is refused");
ok(await throws("insert into public.notification_campaigns (key, channels) values ('x_bad_channel', array['sms'])"), "an unknown channel is refused");
ok(await throws("insert into public.notification_campaigns (key, local_window_start, local_window_end) values ('x_bad_window', 20, 10)"), "a window that ends before it starts is refused");
ok(await throws("insert into public.notification_campaigns (key) values ('Bad Key')"), "a key must be snake_case");

// ── the send ledger ─────────────────────────────────────────────────────────────────────────────────────────
const claim = (anchor, channel = "push", ref = "") =>
  q(`insert into public.notification_campaign_sends (campaign_key, user_id, channel, ref, anchor) values ('come_back_2d', $1, $2, $3, $4)
     on conflict do nothing returning id`, [U(1), channel, ref, anchor]);
ok((await claim("2026-11-01")).length === 1, "the first claim of a send wins");
ok((await claim("2026-11-01")).length === 0, "the same send claimed again gets nothing (no duplicate)");
ok((await claim("2026-11-01", "email")).length === 1, "the other channel is its own send (push AND email both go)");
ok((await claim("2026-11-09")).length === 1, "a later inactivity spell (new anchor) is a new send");
ok((await claim("2026-11-01", "push", "conv-a")).length === 1, "a different ref (another chat) is a new send");
ok(await throws(`insert into public.notification_campaign_sends (campaign_key, user_id, channel) values ('come_back_2d', '${U(1)}', 'sms')`), "an unknown channel is refused");
ok(await throws(`insert into public.notification_campaign_sends (campaign_key, user_id, channel, status) values ('come_back_2d', '${U(1)}', 'push', 'done')`), "an unknown status is refused");
ok(await throws(`insert into public.notification_campaign_sends (campaign_key, user_id, channel, anchor, reason) values ('come_back_2d', '${U(1)}', 'push', 'r1', 'Has Spaces')`), "a reason must be a short code");
ok(await throws(`insert into public.notification_campaign_sends (campaign_key, user_id, channel, anchor, attempts) values ('come_back_2d', '${U(1)}', 'push', 'r2', 11)`), "attempts are capped at 10");
const s = await one(`select status, attempts, ref, anchor from public.notification_campaign_sends where user_id = '${U(1)}' and anchor = '2026-11-09'`);
ok(s.status === "pending" && s.attempts === 0, "a claimed send starts pending with no attempts");
await run([`delete from auth.users where id = '${U(1)}'`]);
ok(Number((await one(`select count(*)::int as n from public.notification_campaign_sends where user_id = '${U(1)}'`)).n) === 0, "a deleted member takes their sends with them");

// ── the type whitelist ──────────────────────────────────────────────────────────────────────────────────────
let refused = [];
for (const t of prevTypes) if (await throws(`insert into public.notifications (user_id, type) values ('${U(2)}', $1)`, [t])) refused.push(t);
ok(refused.length === 0, `every type 0283 allowed is still allowed (refused: ${refused.join(", ")})`);
refused = [];
for (const t of ["welcome", "feature_tip", "come_back", "chat_reminder"]) if (await throws(`insert into public.notifications (user_id, type) values ('${U(2)}', $1)`, [t])) refused.push(t);
ok(refused.length === 0, `the four engine types are allowed (refused: ${refused.join(", ")})`);
ok(await throws(`insert into public.notifications (user_id, type) values ('${U(2)}', 'not_a_type')`), "an unknown type is still refused");

// ── indexes ─────────────────────────────────────────────────────────────────────────────────────────────────
const idx = new Set((await q("select indexname from pg_indexes where schemaname = 'public'")).map((r) => r.indexname));
for (const i of ["conversations_last_message_direct_idx", "profiles_created_at_idx", "notification_campaign_sends_due_idx", "notification_campaign_sends_user_idx", "notification_campaign_sends_campaign_idx"]) ok(idx.has(i), `index ${i}`);

// ── server only ─────────────────────────────────────────────────────────────────────────────────────────────
for (const role of ["anon", "authenticated"]) {
  for (const t of ["notification_campaigns", "notification_campaign_sends"]) {
    await run([`set role ${role}`]);
    const err = await throws(`select * from public.${t}`);
    await run(["reset role"]);
    ok(!!err && /permission denied/i.test(err), `${role} cannot read ${t}`);
  }
}
const rls = await q("select relname, relrowsecurity from pg_class where relname in ('notification_campaigns', 'notification_campaign_sends')");
ok(rls.length === 2 && rls.every((r) => r.relrowsecurity), "row level security is on for both tables");

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nall passed${MUTANT ? ` (mutant ${MUTANT} SURVIVED - the suite has no teeth for it)` : ""}`);
process.exit(failures ? 1 : 0);
