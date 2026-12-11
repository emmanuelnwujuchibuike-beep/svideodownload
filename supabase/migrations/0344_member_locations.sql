-- ═══════════════════════════════════════════════════════════════════════════
--  0344 — a member's country and city, with who may see them (owner, 2026-12-10)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "Set up in profile users can set up location like country and City. They should set it up on sign up or skip and
-- they can set it up later on profile, and after setting up it shows to everyone but they can also set the privacy settings
-- on who can see their location."
--
-- Its own table, NOT columns on profiles: profiles are readable by anyone, so a "who can see it" choice on a profiles column
-- could be read around. Here RLS lets a member read and write only their OWN row, and the profile page reads others' rows on
-- the server and shows one only as visibility allows (lib/profile/location.ts):
--   public     everyone (the default - the owner: "after setting up it shows to everyone")
--   followers  people who follow them
--   private    only them
--
-- Additive and idempotent. No semicolon inside any quoted string.

create table if not exists public.member_locations (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  country_code text,
  city         text,
  visibility   text not null default 'public',
  updated_at   timestamptz not null default now(),
  constraint member_locations_country_chk check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  constraint member_locations_city_chk check (city is null or char_length(city) between 1 and 60),
  constraint member_locations_visibility_chk check (visibility in ('public', 'followers', 'private'))
);
alter table public.member_locations add column if not exists visibility text not null default 'public';
alter table public.member_locations add column if not exists updated_at timestamptz not null default now();

comment on table public.member_locations is '0344: a member country and city and who may see them (public, followers, private).';

alter table public.member_locations enable row level security;
drop policy if exists "member location own read" on public.member_locations;
create policy "member location own read" on public.member_locations for select using ((select auth.uid()) = user_id);
drop policy if exists "member location own insert" on public.member_locations;
create policy "member location own insert" on public.member_locations for insert with check ((select auth.uid()) = user_id);
drop policy if exists "member location own update" on public.member_locations;
create policy "member location own update" on public.member_locations for update using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
