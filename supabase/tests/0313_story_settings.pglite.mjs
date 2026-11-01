// PGlite harness for 0313 (Story settings: per-story audience, Hide story from, replies rule), 2026-10-31.
// Run from a folder where @electric-sql/pglite is installed (e.g. %TEMP%) — copy this file AND
// story-audience-cases.json there, then:
//   node 0313_story_settings.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Applies the REAL 0015, the stories lines of 0081, 0083, 0181, 0285, 0287, the friend_favorites table (0021),
// then the WHOLE 0313 twice (re-runnable). Proves:
//   · every 0287 case still answers the same for an "everyone" story (0313 widened nothing)
//   · a close-friends story reaches only the author's starred friends — including a starred friend of a
//     PRIVATE author (chosen by hand) — and nobody else, not even a follower of a public author
//   · Hide story from beats every tie, including being a close friend
//   · the settings tables are read-only to members (their own rows) and never visible to anon
//   · story_view_access stays service_role only
//
// Mutants (each must FAIL):
//   no-hide          the Hide-story-from check is removed
//   cf-open          a close-friends story is treated like an everyone story
//   open-settings    members may write story_settings directly
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const dir = process.argv[2];
const MUTANT = (process.argv.find((a) => a.startsWith("--mutant=")) ?? "").split("=")[1] ?? "";
const read = (f) => readFileSync(`${dir}/${f}`, "utf8");
const here = dirname(fileURLToPath(import.meta.url));
const { cases } = JSON.parse(readFileSync(join(here, "story-audience-cases.json"), "utf8"));
const mutate = (sql, from, to) => {
  if (!sql.includes(from)) throw new Error(`mutant ${MUTANT} did not apply`);
  return sql.replace(from, to);
};
const storiesOnly = (sql) =>
  sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => /^(alter table public\.stories|create index if not exists stories_)/m.test(s.replace(/^--.*$/gm, "").trim()))
    .map((s) => s.replace(/^(--.*\n)+/g, "") + ";")
    .join("\n");

let m0313 = read("0313_story_settings.sql");
if (MUTANT === "no-hide") m0313 = mutate(m0313, "select 1 from public.story_hidden_from h where h.owner_id = v_author and h.hidden_id = p_viewer", "select 1 where false");
if (MUTANT === "cf-open") m0313 = mutate(m0313, "if v_audience = 'close_friends' and not exists (", "if false and not exists (");
if (MUTANT === "open-settings") m0313 = mutate(m0313, "revoke insert, update, delete, truncate, references, trigger on table public.story_settings from authenticated;", "grant insert, update on table public.story_settings to authenticated;");

const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function public.uuid_generate_v4() returns uuid language sql as $$ select gen_random_uuid() $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.profiles (id uuid primary key, handle text, visibility text not null default 'public', is_suspended boolean default false, is_hidden boolean default false);
create table public.blocks (blocker_id uuid not null, blocked_id uuid not null, expires_at timestamptz, primary key (blocker_id, blocked_id));
create table public.user_restrictions (restrictor_id uuid not null, restricted_id uuid not null, scope text not null, primary key (restrictor_id, restricted_id, scope));
create table public.friendships (user_low uuid not null, user_high uuid not null, primary key (user_low, user_high));
create table public.follows (follower_id uuid not null, following_id uuid not null, primary key (follower_id, following_id));
create table public.conversations (id uuid primary key default gen_random_uuid(), type text not null, user_low uuid, user_high uuid);
create table public.privacy_settings (user_id uuid primary key);
create table public.friend_favorites (user_id uuid not null, friend_id uuid not null, created_at timestamptz default now(), primary key (user_id, friend_id));
`);
await db.exec(read("0015_stories.sql"));
await db.exec(storiesOnly(read("0081_reshare_permissions.sql")));
await db.exec(read("0083_story_thumbnails.sql"));
await db.exec(read("0181_story_views_and_screenshots.sql"));
await db.exec("grant all on all tables in schema public to anon, authenticated, service_role;");
await db.exec(read("0285_stories_security.sql"));
await db.exec(read("0287_story_view_access_followers.sql"));
await db.exec(m0313);
await db.exec(m0313);

let failures = 0;
const ok = (c, m) => {
  if (!c) {
    failures++;
    console.log("FAIL:", m);
  } else console.log("ok:", m);
};
const pair = (a, b) => (a < b ? [a, b] : [b, a]);
const access = async (s, v) => (await db.query("select public.story_view_access($1, $2) as v", [s, v])).rows[0].v;

// 1 · every 0287 case, as an "everyone" story, answers exactly as before
let n = 0;
for (const c of cases) {
  n++;
  const A = `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const V = `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const S = `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const a = c.author;
  const t = c.ties;
  await db.query("insert into auth.users values ($1), ($2)", [A, V]);
  await db.query("insert into public.profiles (id, handle, visibility, is_suspended, is_hidden) values ($1, $2, $3, $4, $5), ($6, $7, 'public', false, false)", [A, a.handle === null ? null : `author${n}`, a.visibility, !!a.suspended, !!a.hidden, V, `viewer${n}`]);
  const [lo, hi] = pair(A, V);
  if (t.friend) await db.query("insert into public.friendships values ($1, $2)", [lo, hi]);
  if (t.follows) await db.query("insert into public.follows values ($1, $2)", [V, A]);
  if (t.chat) await db.query("insert into public.conversations (type, user_low, user_high) values ('direct', $1, $2)", [lo, hi]);
  if (t.blockedBy) await db.query("insert into public.blocks values ($1, $2, null)", [A, V]);
  if (t.blocks) await db.query("insert into public.blocks values ($1, $2, null)", [V, A]);
  if (t.restricted) await db.query("insert into public.user_restrictions values ($1, $2, 'status')", [A, V]);
  if (t.msgRestricted) await db.query("insert into public.user_restrictions values ($1, $2, 'messaging')", [A, V]);
  await db.query("insert into public.stories (id, user_id, media_url) values ($1, $2, 'https://media.test/x.jpg')", [S, A]);
  const got = await access(S, V);
  ok((got === "ok") === c.visible, `[everyone] ${c.label} -> ${got}`);
}

// 2 · close friends and hide-from
let k = 0;
const scene = async ({ visibility = "public", friend = false, follows = false, star = false, hidden = false, audience = "close_friends" }) => {
  k++;
  const A = `d0000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
  const V = `e0000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
  const S = `f0000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
  await db.query("insert into auth.users values ($1), ($2)", [A, V]);
  await db.query("insert into public.profiles (id, handle, visibility) values ($1, $2, $3), ($4, $5, 'public')", [A, `cfa${k}`, visibility, V, `cfv${k}`]);
  const [lo, hi] = pair(A, V);
  if (friend) await db.query("insert into public.friendships values ($1, $2)", [lo, hi]);
  if (follows) await db.query("insert into public.follows values ($1, $2)", [V, A]);
  if (star) await db.query("insert into public.friend_favorites (user_id, friend_id) values ($1, $2)", [A, V]);
  if (hidden) await db.query("insert into public.story_hidden_from (owner_id, hidden_id) values ($1, $2)", [A, V]);
  await db.query("insert into public.stories (id, user_id, media_url, audience) values ($1, $2, 'x', $3)", [S, A, audience]);
  return access(S, V);
};
ok((await scene({ friend: true, star: true })) === "ok", "close friends: a starred friend of a public author sees it");
ok((await scene({ friend: true, follows: true })) === "forbidden", "close friends: an unstarred friend + follower does not");
ok((await scene({ follows: true })) === "forbidden", "close friends: a follower of a public author does not");
ok((await scene({ visibility: "private", friend: true, star: true })) === "ok", "close friends: a starred friend of a PRIVATE author sees it");
ok((await scene({ friend: true, star: true, hidden: true })) === "forbidden", "hide-from beats being a close friend");
ok((await scene({ audience: "everyone", hidden: true })) === "forbidden", "hide-from: an everyone story of a public author is refused");
ok((await scene({ audience: "everyone" })) === "ok", "control: an everyone story of a public author reaches a stranger");

let badAudience = false;
try {
  await db.query("insert into public.stories (user_id, media_url, audience) values ('d0000000-0000-4000-8000-000000000001', 'x', 'circle')");
} catch {
  badAudience = true;
}
ok(badAudience, "an unknown audience is refused by the check constraint");

// 3 · grants and RLS
const acl = (await db.query(`select has_function_privilege('authenticated', 'public.story_view_access(uuid,uuid)', 'execute') as auth,
  has_function_privilege('service_role', 'public.story_view_access(uuid,uuid)', 'execute') as svc,
  has_table_privilege('authenticated', 'public.story_settings', 'insert') as ins,
  has_table_privilege('authenticated', 'public.story_settings', 'update') as upd,
  has_table_privilege('authenticated', 'public.story_hidden_from', 'insert') as hins,
  has_table_privilege('anon', 'public.story_settings', 'select') as anonsel`)).rows[0];
ok(acl.auth === false && acl.svc === true, `story_view_access EXECUTE: authenticated ${acl.auth}, service_role ${acl.svc}`);
ok(!acl.ins && !acl.upd && !acl.hins, `members cannot write settings or the hide list (insert ${acl.ins}, update ${acl.upd}, hide insert ${acl.hins})`);
ok(acl.anonsel === false, "anon cannot read story settings");

// a member reads ONLY their own hide list
const OWNER = "d0000000-0000-4000-8000-000000000005";
const OTHER = "d0000000-0000-4000-8000-000000000006";
await db.exec("set role authenticated");
await db.query("select set_config('test.uid', $1, false)", [OTHER]);
const leaked = (await db.query("select count(*)::int as n from public.story_hidden_from where owner_id = $1", [OWNER])).rows[0].n;
await db.exec("reset role");
ok(leaked === 0, `another member reads none of someone's hide list (${leaked})`);

console.log(failures ? `\n${failures} FAILED${MUTANT ? ` (mutant ${MUTANT})` : ""}` : `\nALL OK${MUTANT ? ` (mutant ${MUTANT} survived — the harness has no teeth for it)` : ""}`);
process.exit(failures ? 1 : 0);
