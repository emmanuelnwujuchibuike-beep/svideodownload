-- 0359 (owner 2026-12-18): on the iOS app, saving media from a link is for Pro members. A free member gets 5 free
-- saves, counted per ACCOUNT and per DEVICE together: a new account on the same phone does not get 5 more.
--
-- One row per free save: the member, a keyed hash of the app's device id (never the id itself), and a keyed hash of
-- what was saved (the link + format), so a retry of the same save is free. Written only by claim_app_free_save,
-- under a lock per member and per device. Service role only; nothing a member can read or write directly.

create table if not exists public.app_free_saves (
  id           uuid primary key default gen_random_uuid(),
  -- set null, not cascade: deleting the account keeps the device's count, so delete-and-sign-up doesn't refill it
  user_id      uuid references auth.users (id) on delete set null,
  device_hash  text,
  subject_hash text not null,
  created_at   timestamptz not null default now()
);
create unique index if not exists app_free_saves_subject_uidx on public.app_free_saves (user_id, subject_hash);
create index if not exists app_free_saves_device_idx on public.app_free_saves (device_hash) where device_hash is not null;
alter table public.app_free_saves enable row level security;

create or replace function public.claim_app_free_save(p_user uuid, p_device text, p_subject text, p_limit integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_used integer;
begin
  if p_user is null or p_subject is null or length(p_subject) < 16 or length(p_subject) > 128
     or (p_device is not null and (length(p_device) < 16 or length(p_device) > 128))
     or p_limit is null or p_limit < 0 or p_limit > 1000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('frenz:app_free_save:' || p_user::text, 0));
  if p_device is not null then perform pg_advisory_xact_lock(hashtextextended('frenz:app_free_save_dev:' || p_device, 0)); end if;

  if exists (select 1 from public.app_free_saves where user_id = p_user and subject_hash = p_subject) then
    select count(*) into v_used from public.app_free_saves where user_id = p_user or (p_device is not null and device_hash = p_device);
    return jsonb_build_object('ok', true, 'already', true, 'used', v_used, 'limit', p_limit);
  end if;
  select count(*) into v_used from public.app_free_saves where user_id = p_user or (p_device is not null and device_hash = p_device);
  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'reason', 'used_up', 'used', v_used, 'limit', p_limit);
  end if;
  insert into public.app_free_saves (user_id, device_hash, subject_hash) values (p_user, p_device, p_subject);
  return jsonb_build_object('ok', true, 'used', v_used + 1, 'limit', p_limit);
end;
$$;

do $$
begin
  execute 'revoke all on table public.app_free_saves from public, anon, authenticated';
  execute 'grant select, insert on table public.app_free_saves to service_role';
  execute 'revoke all on function public.claim_app_free_save(uuid, text, text, integer) from public, anon, authenticated';
  execute 'grant execute on function public.claim_app_free_save(uuid, text, text, integer) to service_role';
end
$$;
