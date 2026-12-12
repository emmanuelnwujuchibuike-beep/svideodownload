-- ═══════════════════════════════════════════════════════════════════════════
--  0350 — who can see a member's location: Only me, FRIENDS, Everyone (2026-12-12)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "users can choose to set location on private, friends or public". 0344 shipped Followers in Friends' place.
-- Every row that chose followers now reads friends, and the check allows public, friends and private only.
--
-- Depends on 0344. Safe to run twice. No semicolon inside any quoted string or comment.

alter table public.member_locations drop constraint if exists member_locations_visibility_chk;
update public.member_locations set visibility = 'friends' where visibility = 'followers';
alter table public.member_locations add constraint member_locations_visibility_chk check (visibility in ('public', 'friends', 'private'));

-- People you may know reads members near the viewer by country and city (lib/social/people/engine.ts)
create index if not exists member_locations_country_city_idx on public.member_locations (country_code, lower(city)) where visibility = 'public';
