// 0326 — Create Post: who may see a post, drafts, reorder, hashtags, mention search. On the REAL functions in PGlite.
//   node 0326_create_post.pglite.mjs <repo>/supabase/migrations [--mutant=<name>]
//
// Replays every migration in order (statements needing Supabase's own schemas fail alone, as on any plain Postgres),
// applies 0326 a second time, then drives the functions as the app does.
//
// --mutant=<name> breaks one protection and the run must FAIL:
//   no-status        a draft-stage post (processing) shows to others          -> unpublished posts leak
//   no-close         close friends = any friend                              -> a close-friends post reaches every friend
//   no-expiry        an ended Exclusive subscription still counts            -> paid posts for free
//   no-block         blocks are ignored                                      -> a blocked person sees the post
//   no-only-me       "only me" reaches friends                               -> a private post leaks
//   reorder-partial  a reorder may drop items                                -> media lost on reorder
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
const as = async (uid) => db.query("select set_config('test.uid', $1, false)", [uid ?? ""]);

for (const s of split(STUB)) await db.exec(s);
await db.exec(`alter table auth.users add column if not exists phone text, add column if not exists phone_confirmed_at timestamptz, add column if not exists created_at timestamptz default now()`);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) for (const s of split(readFileSync(`${dir}/${f}`, "utf8"))) { try { await db.exec(s); } catch { /* needs a Supabase schema this harness lacks */ } }
for (const s of split(readFileSync(`${dir}/0326_create_post.sql`, "utf8"))) { try { await db.exec(s); } catch (e) { ok(false, `0326 applies twice: ${e.message.slice(0, 120)}`); } }

const fnBody = async (name) => (await one("select pg_get_functiondef(p.oid) d from pg_proc p where p.proname = $1", [name])).d;
const mutate = async (name, from, to) => { const b = await fnBody(name); const m = b.split(from).join(to); if (m === b) throw new Error(`mutant on ${name} did not apply`); await db.exec(m); };
if (MUTANT === "no-status") await mutate("can_view_post", "if v_status <> 'published' then return false; end if;", "");
if (MUTANT === "no-close") await mutate("can_view_post", "select 1 from public.friend_favorites ff where ff.user_id = v_author and ff.friend_id = p_viewer", "select 1 from public.friendships f where (f.user_low = v_author and f.user_high = p_viewer) or (f.user_low = p_viewer and f.user_high = v_author)");
if (MUTANT === "no-expiry") await mutate("can_view_post", "and m.period_end > now()", "");
if (MUTANT === "no-block") await mutate("can_view_post", "if p_viewer is not null and exists (\n    select 1 from public.blocks b", "if false and exists (\n    select 1 from public.blocks b");
if (MUTANT === "no-only-me") await mutate("can_view_post", "  return false;\nend;", "  return true;\nend;");
if (MUTANT === "reorder-partial") {
  await mutate("reorder_draft_media", "if v_n <> v_has or", "if");
  // the deferred one-item-per-position rule is the second layer that also stops it: without it too, nothing is left
  await db.exec("alter table public.post_draft_media drop constraint post_draft_media_position_uniq");
}

// the harness stub creates a minimal profiles table, so 0001's avatar_url never lands here (production has it)
await db.exec("alter table public.profiles add column if not exists avatar_url text");

// ── fixtures: author 1, friend 2 (starred), friend 3 (not starred), follower 4, subscriber 5, stranger 6, blocked 7 ──
await db.exec("alter table auth.users disable trigger user");
for (let n = 1; n <= 9; n++) {
  await db.query("insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())", [U(n), `u${n}@t.test`]);
  await db.query("insert into public.profiles (id) values ($1) on conflict do nothing", [U(n)]);
  await db.query("update public.profiles set handle = $2, display_name = $3 where id = $1", [U(n), `user${n}`, `User ${n}`]);
}
await db.query("update public.profiles set handle = 'adaeze', display_name = 'Adaeze Okafor' where id = $1", [U(2)]);
await db.query("update public.profiles set handle = 'adam', display_name = 'Adam B' where id = $1", [U(3)]);
const pair = (a, b) => (a < b ? [a, b] : [b, a]);
for (const f of [2, 3]) await db.query("insert into public.friendships (user_low, user_high) values ($1, $2)", pair(U(1), U(f)));
await db.query("insert into public.friend_favorites (user_id, friend_id) values ($1, $2)", [U(1), U(2)]);
await db.query("insert into public.follows (follower_id, following_id) values ($1, $2)", [U(4), U(1)]);
await db.query("insert into public.follows (follower_id, following_id) values ($1, $2)", [U(1), U(3)]);
await db.query("insert into public.blocks (blocker_id, blocked_id) values ($1, $2)", [U(1), U(7)]);
const member = async (u, end) => db.query(
  "insert into public.creator_memberships (creator_id, member_id, status, billing, period_end) values ($1, $2, 'active', 'sub', $3)",
  [U(1), U(u), end],
).catch((e) => ok(false, `membership fixture: ${e.message.slice(0, 100)}`));
await member(5, new Date(Date.now() + 7 * 86400000).toISOString());
await member(8, new Date(Date.now() - 86400000).toISOString());

let seq = 0;
const post = async (fields = {}) => {
  const id = `22222222-2222-4222-8222-${String(++seq).padStart(12, "0")}`;
  const f = { audience: "public", visibility: "public", status: "published", ...fields };
  await db.query(
    "insert into public.posts (id, publisher_id, source_url, source_url_hash, platform, title, media_kind, audience, visibility, status) values ($1, $2, $3, $4, 'frenz', '', 'image', $5, $6, $7)",
    [id, U(1), `https://media.test/${id}.jpg`, id, f.audience, f.visibility, f.status],
  );
  return id;
};
const sees = async (p, viewer) => rpc("select public.can_view_post($1, $2)", [p, viewer === null ? null : U(viewer)]);

// ── 1. who may see a post ──
{
  const pub = await post();
  ok((await sees(pub, null)) === true && (await sees(pub, 6)) === true, "a public post: everyone, signed in or not");
  ok((await sees(pub, 7)) === false, "never someone the author blocked");

  const proc = await post({ status: "processing" });
  ok((await sees(proc, 1)) === true, "the author sees their post while it is processing");
  ok((await sees(proc, 6)) === false && (await sees(proc, 2)) === false, "nobody else sees it before it is published");
  const sched = await post({ status: "scheduled" });
  ok((await sees(sched, 4)) === false, "nor a scheduled one");

  const frenz = await post({ audience: "frenz", visibility: "private" });
  ok((await sees(frenz, 2)) === true && (await sees(frenz, 3)) === true, "Frenz: every friend");
  ok((await sees(frenz, 4)) === false && (await sees(frenz, null)) === false, "not a follower who isn't a friend, not a visitor");

  const close = await post({ audience: "close_friends", visibility: "private" });
  ok((await sees(close, 2)) === true, "close friends: a starred friend");
  ok((await sees(close, 3)) === false, "not a friend who isn't starred");

  const subs = await post({ audience: "subscribers", visibility: "private" });
  ok((await sees(subs, 5)) === true, "subscribers: an active Exclusive subscriber");
  ok((await sees(subs, 8)) === false, "not one whose subscription ended");
  ok((await sees(subs, 2)) === false, "not a friend who doesn't subscribe");

  const me = await post({ audience: "only_me", visibility: "private" });
  ok((await sees(me, 1)) === true, "only me: the author");
  ok((await sees(me, 2)) === false && (await sees(me, 5)) === false, "nobody else, not even a close friend or subscriber");

  const legacy = await post({ visibility: "followers" });
  ok((await sees(legacy, 4)) === true && (await sees(legacy, 6)) === false, "an older followers-only post keeps its rule");

  await db.query("update public.profiles set is_suspended = true where id = $1", [U(1)]);
  ok((await sees(pub, 6)) === false, "a suspended author's posts are hidden");
  await db.query("update public.profiles set is_suspended = false where id = $1", [U(1)]);

  ok(!!(await throws("update public.posts set audience = 'everyone' where id = $1", [pub])), "an unknown audience is refused");
  ok(!(await throws("update public.posts set status = 'failed' where id = $1", [proc])), "'failed' is a status");
  ok(!!(await throws("update public.posts set aspect_ratio = '2:3' where id = $1", [pub])), "only the four ratios");
  ok(!!(await throws("update public.posts set block = '{\"type\":\"script\"}'::jsonb where id = $1", [pub])), "only the four block types");
  ok(!(await one("select has_function_privilege('anon', 'public.can_view_post(uuid, uuid)', 'execute') v")).v, "visitors can't call can_view_post");
}

// ── 2. drafts and reorder ──
{
  const d = (await one("insert into public.post_drafts (owner_id, client_draft_id) values ($1, 'draft-abc-123') returning id", [U(1)])).id;
  ok(!!(await throws("insert into public.post_drafts (owner_id, client_draft_id) values ($1, 'draft-abc-123')", [U(1)])), "one draft per client id: a retry finds it, never a second");
  const m = [];
  for (let i = 0; i < 3; i++) m.push((await one("insert into public.post_draft_media (draft_id, owner_id, position, kind) values ($1, $2, $3, 'image') returning id", [d, U(1), i])).id);
  ok(!!(await throws("insert into public.post_draft_media (draft_id, owner_id, position, kind) values ($1, $2, 20, 'image')", [d, U(1)])), "at most 20 items (positions 0-19)");
  ok((await rpc("select public.reorder_draft_media($1, $2, $3::uuid[])", [U(1), d, [m[2], m[0], m[1]]])) === true, "reorder: a full permutation");
  const order = (await q("select id from public.post_draft_media where draft_id = $1 order by position", [d])).map((r) => r.id);
  ok(JSON.stringify(order) === JSON.stringify([m[2], m[0], m[1]]), "the new order is saved, positions swapped in one go");
  ok((await rpc("select public.reorder_draft_media($1, $2, $3::uuid[])", [U(2), d, [m[0], m[1], m[2]]])) === false, "only the draft's owner reorders it");
  // refused either way: the function says no, or the deferred position rule throws at commit
  const partial = await rpc("select public.reorder_draft_media($1, $2, $3::uuid[])", [U(1), d, [m[0], m[1]]]).catch(() => false);
  ok(partial === false, "a list missing an item is refused");
  const positions = (await q("select position from public.post_draft_media where draft_id = $1 order by position", [d])).map((r) => r.position);
  ok(JSON.stringify(positions) === "[0,1,2]", "every item keeps its own place");
  ok((await q("select 1 from public.post_draft_media where draft_id = $1", [d])).length === 3, "and nothing was lost");
  ok(!(await one("select has_table_privilege('authenticated', 'public.post_drafts', 'select') v")).v, "members can't read drafts directly");
}

// ── 3. hashtags and search ──
{
  const p1 = await post();
  const p2 = await post();
  const tag = (await one("insert into public.hashtags (tag) values ('lagosfood') returning id")).id;
  await db.query("insert into public.hashtags (tag) values ('lagos')");
  ok(!!(await throws("insert into public.hashtags (tag) values ('Lagos')")), "tags are stored lower-case only");
  await db.query("insert into public.post_hashtags (post_id, hashtag_id) values ($1, $3), ($2, $3)", [p1, p2, tag]);
  ok((await one("select post_count from public.hashtags where id = $1", [tag])).post_count === 2, "a tag counts its posts");
  await db.query("delete from public.posts where id = $1", [p1]);
  ok((await one("select post_count from public.hashtags where id = $1", [tag])).post_count === 1, "and a deleted post leaves the count");

  await as(U(1));
  const found = await q("select tag from public.search_hashtags('lag')");
  ok(found[0]?.tag === "lagosfood", "# search: the most-used match first");
  const trending = await q("select tag from public.search_hashtags('')");
  ok(trending.length === 1 && trending[0].tag === "lagosfood", "# alone: tags used in the last 48 hours");

  const people = await q("select handle, followed from public.search_users_for_mention('@ada')");
  ok(people.length === 2 && people[0].handle === "adam" && people[0].followed === true, "@ search: someone you follow comes first");
  ok(people[1].handle === "adaeze", "then the other match");
  const blocked = await q("select handle from public.search_users_for_mention('user7')");
  ok(blocked.length === 0, "never someone you blocked");
  ok((await q("select handle from public.search_users_for_mention('user1')")).length === 0, "never yourself");
  ok((await rpc("select public.get_close_friends_count()")) === 1, "close friends count: the starred friends");
  const times = await q("select hour, minute from public.get_best_post_times('Africa/Lagos')");
  ok(times.length === 2 && times[0].hour === 12 && times[1].hour === 20, "best times: 12:30 and 20:00 until there is enough to go on");
  await as(null);
  ok((await q("select * from public.search_users_for_mention('ada')")).length === 0, "search needs a signed-in member");
}

console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
