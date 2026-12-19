-- ═══════════════════════════════════════════════════════════════════════════
--  0365 — The app's own monthly save limit, and a reward ad before a free save (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-12-19: "Remember the reward ad and all ad for free users on the app, and is applied to limit per month,
-- and set in admin dashboard where I can set limit for app and website separately." Decisions the same day: AdMob
-- first, then a Frenz ad-platform video campaign, else no ad; used up → blocked until next month.
--
-- Extends 0359 (app_free_saves), rebuilds nothing:
--   · app_free_saves.period ('2026-12', UTC) — the count is per month, for the account and the phone together. The
--     same link + format saved again in the same month is still one save; in a new month it is a new one.
--   · app_reward_sessions — one reward ad watched for one Save tap, good for `items` files of that save, for 30
--     minutes. Granted by AdMob's server-side verification (/api/admob/ssv), by a Frenz campaign played its minimum
--     time, or with no ad when none was available (the server records which).
--   · claim_app_save_monthly — the save, the month's count and the reward spent in ONE transaction, under the same
--     locks as 0359, so two phones racing can't pass the limit and one ad can't pay for more files than it covered.
--   · The limit itself is an admin setting (settings.app_limits, lib/downloads/app-limits.ts), not a column.
--
-- Safe to run twice.

alter table public.app_free_saves add column if not exists period text;
update public.app_free_saves set period = to_char(created_at at time zone 'UTC', 'YYYY-MM') where period is null;
alter table public.app_free_saves alter column period set default to_char(now() at time zone 'UTC', 'YYYY-MM');
alter table public.app_free_saves alter column period set not null;
drop index if exists public.app_free_saves_subject_uidx;
create unique index if not exists app_free_saves_subject_period_uidx on public.app_free_saves (user_id, subject_hash, period);
create index if not exists app_free_saves_period_user_idx on public.app_free_saves (period, user_id);
create index if not exists app_free_saves_period_device_idx on public.app_free_saves (period, device_hash) where device_hash is not null;

create table if not exists public.app_reward_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  device_hash text,
  items       integer not null check (items between 1 and 50),
  used        integer not null default 0 check (used >= 0),
  -- which ad paid for it: admob (server-verified or client-reported, see app_limits.requireAdmobSsv), a Frenz
  -- campaign, or none (no ad was available)
  source      text check (source is null or source in ('admob', 'admob_ssv', 'campaign', 'none')),
  campaign_id uuid,
  status      text not null default 'started' check (status in ('started', 'granted')),
  created_at  timestamptz not null default now(),
  granted_at  timestamptz,
  expires_at  timestamptz not null default now() + interval '30 minutes',
  check (used <= items)
);
create index if not exists app_reward_sessions_user_idx on public.app_reward_sessions (user_id, created_at desc);
alter table public.app_reward_sessions enable row level security;
comment on table public.app_reward_sessions is 'One reward ad watched for one app Save (0365): good for `items` files, 30 minutes. Service role only.';

create or replace function public.claim_app_save_monthly(
  p_user uuid, p_device text, p_subject text, p_limit integer, p_period text, p_reward uuid, p_reward_required boolean
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_used integer;
  v_ok   uuid;
begin
  if p_user is null or p_subject is null or length(p_subject) < 16 or length(p_subject) > 128
     or (p_device is not null and (length(p_device) < 16 or length(p_device) > 128))
     or p_limit is null or p_limit < 0 or p_limit > 10000
     or p_period is null or p_period !~ '^\d{4}-\d{2}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('frenz:app_free_save:' || p_user::text, 0));
  if p_device is not null then perform pg_advisory_xact_lock(hashtextextended('frenz:app_free_save_dev:' || p_device, 0)); end if;

  select count(*) into v_used from public.app_free_saves
   where period = p_period and (user_id = p_user or (p_device is not null and device_hash = p_device));

  -- a retry of a save already made this month: free, and no second ad
  if exists (select 1 from public.app_free_saves where user_id = p_user and subject_hash = p_subject and period = p_period) then
    return jsonb_build_object('ok', true, 'already', true, 'used', v_used, 'limit', p_limit);
  end if;
  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'reason', 'used_up', 'used', v_used, 'limit', p_limit);
  end if;
  if p_reward_required then
    update public.app_reward_sessions set used = used + 1
     where id = p_reward and user_id = p_user and status = 'granted' and used < items and expires_at > now()
     returning id into v_ok;
    if v_ok is null then
      return jsonb_build_object('ok', false, 'reason', 'reward_required', 'used', v_used, 'limit', p_limit);
    end if;
  end if;
  insert into public.app_free_saves (user_id, device_hash, subject_hash, period) values (p_user, p_device, p_subject, p_period);
  return jsonb_build_object('ok', true, 'used', v_used + 1, 'limit', p_limit);
end;
$$;

do $$
begin
  execute 'revoke all on table public.app_reward_sessions from public, anon, authenticated';
  execute 'grant select, insert, update on table public.app_reward_sessions to service_role';
  execute 'grant update on table public.app_free_saves to service_role';
  execute 'revoke all on function public.claim_app_save_monthly(uuid, text, text, integer, text, uuid, boolean) from public, anon, authenticated';
  execute 'grant execute on function public.claim_app_save_monthly(uuid, text, text, integer, text, uuid, boolean) to service_role';
end
$$;
