// PGlite harness for 0363 (promote a post, Everywhere price). node t0363.mjs <0363.sql> [--mutant]
// Needs @electric-sql/pglite (not a project dependency): run it from a folder where it is installed.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const file = process.argv[2];
const MUTANT = process.argv.includes("--mutant");
const db = new PGlite();
const A = "a0000000-0000-4000-8000-000000000001"; // the Everywhere application
const D7 = "d0000000-0000-4000-8000-000000000007";
const D1 = "d0000000-0000-4000-8000-000000000001";
const c = (n) => `c0000000-0000-4000-8000-00000000000${n}`;
await db.exec(`create role anon; create role authenticated; create role service_role;
create table ad_platform_settings (id boolean primary key default true, ads_enabled boolean default true, default_slot_count int default 10,
  views_enabled boolean default true, views_min_target int default 1000, views_max_target int default 1000000, views_target_step int default 1000,
  views_auto_extend boolean default true, views_extension_days int default 7, views_max_extensions int default 2,
  fixed_enabled boolean default true, views_min_checkout_minor int default 0, display_currency text default 'USD');
insert into ad_platform_settings default values;
create table ad_durations (id uuid primary key, name text, duration_days int, enabled boolean default true, views_enabled boolean default true);
insert into ad_durations values ('${D7}', '7 days', 7, true, true), ('${D1}', '1 day', 1, false, true);
create table ad_formats (code text primary key, media_types text[], width int, height int, rotation_seconds int, slot_count int, no_consecutive_repeat boolean,
  max_duration_seconds int, max_file_bytes bigint, max_width int, max_height int, min_gap_seconds int, enabled boolean default true, sort_order int default 0);
insert into ad_formats (code, media_types, max_duration_seconds) values ('CONTENT_BANNER', '{image,video}', 30);
create table ad_placements (id uuid primary key, code text, format_code text, page_scope text[], enabled boolean default true, priority int default 0, sort_order int default 0);
insert into ad_placements (id, code, format_code) values ('b0000000-0000-4000-8000-000000000001', 'feed_banner', 'CONTENT_BANNER');
create table advertisers (id uuid primary key, status text, display_name text);
insert into advertisers values ('e0000000-0000-4000-8000-000000000001', 'active', 'Ada');
create table ad_campaigns (id uuid primary key, application_id uuid, placement_id uuid, duration_id uuid, pricing_model text default 'fixed_duration',
  target_views int, status text default 'draft', payment_verified_at timestamptz, advertiser_id uuid, brand_name text,
  start_at timestamptz, end_at timestamptz, target_pages jsonb default '[]', target_locations jsonb default '[]', activated_at timestamptz);
create table ad_slots (campaign_id uuid, placement_id uuid, slot_number int, status text);
create table ad_creatives (id uuid primary key, campaign_id uuid, format_code text, media_type text, media_url text, thumbnail_url text, destination_url text,
  headline text, description text, duration_seconds numeric, width int, height int, file_size_bytes bigint, status text, validation_status text,
  url_validation_status text, slides jsonb, audio_url text, created_at timestamptz default now());
create function ad_price_for(uuid, uuid, text) returns jsonb language sql as $$ select '{"ok":true,"total":777,"path":"fixed"}'::jsonb $$;
create function ad_views_price_for(uuid, uuid, integer, text) returns jsonb language sql as $$ select '{"ok":true,"total":555,"path":"views"}'::jsonb $$;
create function ad_views_discount_percent(integer) returns integer language sql as $$ select case when $1 >= 100000 then 10 else 0 end $$;`);
let sql = readFileSync(file, "utf8");
if (MUTANT) sql = sql.replace("v_share := v_total / v_n + case when v_rank = 0 then v_total % v_n else 0 end;", "v_share := v_total / v_n;");
const run = async () => { for (const s of sql.split(/;\s*\n(?=(?:create|do|alter|revoke|grant|drop|comment)\b)/)) await db.exec(s); };
await run(); await run();
let failures = 0;
const ok = (cond, m) => { if (!cond) { failures++; console.log("FAIL:", m); } else console.log("ok:", m); };
const q = async (id, cur = "USD") => (await db.query(`select ad_campaign_quote($1, $2) q`, [id, cur])).rows[0].q;

// three Everywhere campaigns (feed, reels, stories), one cancelled, and an ordinary campaign
await db.exec(`insert into ad_campaigns (id, application_id, duration_id, status) values
  ('${c(1)}', '${A}', '${D7}', 'draft'), ('${c(2)}', '${A}', '${D7}', 'draft'), ('${c(3)}', '${A}', '${D7}', 'draft'), ('${c(4)}', '${A}', '${D7}', 'cancelled');
  update ad_campaigns set bundle = 'everywhere' where application_id = '${A}';
  insert into ad_campaigns (id, duration_id) values ('${c(5)}', '${D7}');`);

ok((await q(c(1))).reason === "everywhere_disabled", "off by default: nothing is sold until the owner switches it on");
await db.exec(`update ad_platform_settings set everywhere_enabled = true`);
ok((await q(c(1))).reason === "no_price", "no Everywhere price for the period: refused");
await db.exec(`insert into ad_everywhere_prices values ('${D7}', 'USD', 1001, true, now())`);
const shares = [await q(c(1)), await q(c(2)), await q(c(3))];
ok(shares.every((s) => s.ok && s.bundle === "everywhere" && s.bundle_size === 3), "each live campaign is quoted as one of three (the cancelled one doesn't count)");
ok(shares.map((s) => Number(s.total)).join() === "335,333,333", "the first takes the remainder: 335 + 333 + 333");
ok(shares.reduce((t, s) => t + Number(s.total), 0) === 1001, "the lines add up to exactly the Everywhere price");
ok(shares.every((s) => Number(s.bundle_total) === 1001 && s.duration_days === 7), "each line carries the whole price and the period");
ok((await q(c(5))).path === "fixed", "an ordinary campaign is priced as before");
await db.exec(`update ad_campaigns set duration_id = '${D1}' where application_id = '${A}'`);
ok((await q(c(1))).reason === "duration_disabled", "a switched-off period is refused");
await db.exec(`update ad_campaigns set duration_id = '${D7}' where application_id = '${A}'`);
await db.exec(`update ad_everywhere_prices set enabled = false`);
ok((await q(c(1))).reason === "no_price", "a switched-off price is refused");
await db.exec(`update ad_everywhere_prices set enabled = true`);

// by views
await db.exec(`update ad_campaigns set pricing_model = 'views_based', bundle_target_views = 30000, target_views = 10000 where application_id = '${A}'`);
ok((await q(c(1))).reason === "views_not_offered", "by views needs the admin's Everywhere rate");
await db.exec(`update ad_platform_settings set everywhere_views_rate_per_1000_minor = 300`);
const v = [await q(c(1)), await q(c(2)), await q(c(3))];
ok(v.every((s) => s.ok && s.pricing_model === "views_based" && Number(s.bundle_target_views) === 30000), "views: one target for the whole post");
ok(v.reduce((t, s) => t + Number(s.total), 0) === 9000, "views: 30,000 x $3.00 per 1,000 = $90.00, split exactly");
ok(v.every((s) => s.terms && s.terms.extension_days === 7), "views: the delivery terms are sold with each line");
await db.exec(`update ad_campaigns set target_views = 9999 where id = '${c(2)}'`);
ok((await q(c(2))).reason === "target_split", "a share of the target that isn't the split is refused");
await db.exec(`update ad_campaigns set target_views = 10000 where id = '${c(2)}'`);
ok((await q(c(1), "NGN")).reason === "currency_unsupported", "views are sold in USD only");
await db.exec(`update ad_campaigns set bundle_target_views = 30500 where application_id = '${A}'`);
ok((await q(c(1))).reason === "target_step", "off the step: refused");
await db.exec(`update ad_campaigns set bundle_target_views = 100000, target_views = 33333 where application_id = '${A}'; update ad_campaigns set target_views = 33334 where id = '${c(1)}'`);
const big = [await q(c(1)), await q(c(2)), await q(c(3))];
ok(big.reduce((t, s) => t + Number(s.total), 0) === 27000 && big[0].discount_percent === 10, "the volume discount applies to the whole target ($300 - 10%)");
await db.exec(`update ad_platform_settings set views_enabled = false`);
ok((await q(c(1))).reason === "views_pricing_disabled", "views off everywhere: refused");

// the menu, the snapshot and who may call what
const cat = (await db.query(`select ad_everywhere_catalog() c`)).rows[0].c;
ok(cat.enabled === true && cat.periods.length === 1 && Number(cat.periods[0].price_minor) === 1001 && cat.views === null, "the menu: on, one priced period, no views while views are off");
await db.exec(`insert into ad_creatives (id, campaign_id, status, post_id, play_seconds) values ('f0000000-0000-4000-8000-000000000001', '${c(1)}', 'active', '${c(9)}', 30);
  update ad_campaigns set status = 'active', payment_verified_at = now(), end_at = now() + interval '1 day', advertiser_id = 'e0000000-0000-4000-8000-000000000001', placement_id = 'b0000000-0000-4000-8000-000000000001', promoted_post_id = '${c(9)}' where id = '${c(1)}'`);
const snap = (await db.query(`select ad_serving_snapshot() s`)).rows[0].s;
const live = snap.campaigns.find((x) => x.id === c(1));
ok(live && live.promoted_post_id === c(9) && live.creatives[0].post_id === c(9) && live.creatives[0].play_seconds === 30, "the serving snapshot carries the post and how much of it plays");
for (const role of ["anon", "authenticated"]) ok(!(await db.query(`select has_function_privilege('${role}', 'public.ad_everywhere_quote(uuid, text)', 'execute') v`)).rows[0].v, `${role} cannot call the quote`);
ok((await db.query(`select has_function_privilege('anon', 'public.ad_everywhere_catalog()', 'execute') v`)).rows[0].v, "anyone can read the menu");
let bad = false;
try { await db.exec(`update ad_campaigns set bundle = 'somewhere' where id = '${c(1)}'`); } catch { bad = true; }
ok(bad, "only 'everywhere' is a bundle");
console.log(failures ? `\n${failures} FAILED${MUTANT ? " (expected under --mutant)" : ""}` : "\nALL PASSED");
process.exit(failures ? 1 : 0);
