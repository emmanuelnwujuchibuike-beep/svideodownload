-- 0354 · PRIVATE HISTORY (owner, 2026-12-15): a member moves any History item into Private, behind a History PIN.
--
-- Plain DDL first, functions last (a migration can stop after a dollar-quoted block - see 0130/0131).
--
-- 1. downloads.is_private / private_since. A private row is INVISIBLE to every client read: the owner policies below
--    only match rows that are not private, so the normal History read (features/history/sync.ts, the browser client)
--    never returns one, and the browser can neither make a row private nor make it normal again. Every private
--    operation goes through the server (app/api/history/private/*) and the functions below.
-- 2. history_pins / history_pin_attempts / history_pin_resets: the History PIN - a scrypt hash of HMAC(server pepper,
--    PIN), attempt counting with growing lockouts, and emailed reset codes (only their HMAC). The same design as the
--    Frenz Coin PIN (0282), in separate tables: the History PIN is never the money PIN. No API role can read them.
-- 3. history_private_sessions: after a correct PIN, a short unlock session for one browser (an httpOnly cookie holds a
--    random token, the table holds only its HMAC). It ends on inactivity (timeout_minutes, sliding), on Lock, on sign-out.

alter table public.downloads add column if not exists is_private boolean not null default false;
alter table public.downloads add column if not exists private_since timestamptz;
create index if not exists downloads_user_private_idx on public.downloads (user_id, is_private, created_at desc);

create table if not exists public.history_pins (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  pin_hash        bytea not null,
  pin_salt        bytea not null,
  params          jsonb not null,
  failed_attempts integer not null default 0,
  lock_count      integer not null default 0,
  locked_until    timestamptz,
  last_failed_at  timestamptz,
  last_success_at timestamptz,
  timeout_minutes integer not null default 5,
  set_at          timestamptz not null default now(),
  changed_at      timestamptz,
  updated_at      timestamptz not null default now(),
  constraint history_pins_hash_chk check (octet_length(pin_hash) between 32 and 64 and octet_length(pin_salt) between 16 and 64),
  constraint history_pins_counts_chk check (failed_attempts >= 0 and lock_count >= 0),
  constraint history_pins_timeout_chk check (timeout_minutes between 1 and 60)
);
alter table public.history_pins enable row level security;
revoke all on public.history_pins from public, anon, authenticated, service_role;
comment on table public.history_pins is 'Private History PIN (0354): a scrypt hash of HMAC(server pepper, PIN) with its salt and parameters, attempt counters and the unlock timeout. Readable by NO API role: only the history PIN functions use it. Never the Frenz Coin PIN.';

create table if not exists public.history_pin_attempts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  purpose     text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  consumed_at timestamptz,
  outcome     text,
  constraint history_pin_attempts_purpose_chk check (purpose in ('unlock', 'change')),
  constraint history_pin_attempts_outcome_chk check (outcome is null or outcome in ('ok', 'failed', 'locked', 'reset'))
);
create index if not exists history_pin_attempts_user_idx on public.history_pin_attempts (user_id, created_at desc);
alter table public.history_pin_attempts enable row level security;
revoke all on public.history_pin_attempts from public, anon, authenticated, service_role;
comment on table public.history_pin_attempts is 'Private History PIN attempts (0354): one single-use row per PIN entry, counted when it begins. No PIN is stored. Function access only.';

create table if not exists public.history_pin_resets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  code_hash     bytea not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  attempts      integer not null default 0,
  consumed_at   timestamptz,
  superseded_at timestamptz,
  failed_at     timestamptz,
  constraint history_pin_resets_hash_chk check (octet_length(code_hash) = 32),
  constraint history_pin_resets_attempts_chk check (attempts >= 0)
);
create unique index if not exists history_pin_resets_live_uidx on public.history_pin_resets (user_id) where consumed_at is null and superseded_at is null and failed_at is null;
create index if not exists history_pin_resets_user_idx on public.history_pin_resets (user_id, created_at desc);
alter table public.history_pin_resets enable row level security;
revoke all on public.history_pin_resets from public, anon, authenticated, service_role;
comment on table public.history_pin_resets is 'Private History PIN reset codes (0354): only an HMAC(server pepper) of the emailed code, its expiry, tries and single use. Function access only.';

create table if not exists public.history_private_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  token_hash   bytea not null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz,
  constraint history_private_sessions_hash_chk check (octet_length(token_hash) = 32)
);
create index if not exists history_private_sessions_user_idx on public.history_private_sessions (user_id, expires_at desc);
alter table public.history_private_sessions enable row level security;
revoke all on public.history_private_sessions from public, anon, authenticated, service_role;
comment on table public.history_private_sessions is 'Private History unlock sessions (0354): the HMAC of a random browser token, sliding inactivity expiry, revocation. Function access only.';

-- the owner policies now match NON-private rows only (an admin reads non-private rows only, too)
drop policy if exists "downloads owner select" on public.downloads;
create policy "downloads owner select" on public.downloads
  for select using ((auth.uid() = user_id or public.is_admin()) and not is_private);

drop policy if exists "downloads owner insert" on public.downloads;
create policy "downloads owner insert" on public.downloads
  for insert with check (auth.uid() = user_id and not is_private);

drop policy if exists "downloads owner update" on public.downloads;
create policy "downloads owner update" on public.downloads
  for update using (auth.uid() = user_id and not is_private) with check (auth.uid() = user_id and not is_private);

drop policy if exists "downloads owner delete" on public.downloads;
create policy "downloads owner delete" on public.downloads
  for delete using (auth.uid() = user_id and not is_private);

-- ── functions (last) ──────────────────────────────────────────────────────────

create or replace function public.history_pin_setting(p_policy jsonb, p_key text, p_default integer, p_min integer, p_max integer) returns integer
language plpgsql immutable as $$
declare
  v text := p_policy ->> p_key;
begin
  if v is null or v !~ '^[0-9]{1,6}$' then return p_default; end if;
  return greatest(p_min, least(p_max, v::integer));
end;
$$;

create or replace function public.history_pin_lock(p_user uuid, p_policy jsonb) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_lock_count integer;
  v_minutes    integer;
  v_until      timestamptz;
begin
  select lock_count into v_lock_count from public.history_pins where user_id = p_user;
  v_minutes := least(1440, public.history_pin_setting(p_policy, 'lockMinutes', 15, 1, 1440) * (2 ^ least(coalesce(v_lock_count, 0), 7))::integer);
  v_until := now() + make_interval(mins => v_minutes);
  update public.history_pins set locked_until = v_until, lock_count = lock_count + 1, failed_attempts = 0, updated_at = now() where user_id = p_user;
  return v_until;
end;
$$;

create or replace function public.history_pin_status(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v public.history_pins%rowtype;
begin
  select * into v from public.history_pins where user_id = p_user;
  return jsonb_build_object('set', v.user_id is not null, 'locked_until', case when v.locked_until > now() then v.locked_until end,
                            'timeout_minutes', coalesce(v.timeout_minutes, 5));
end;
$$;

create or replace function public.set_history_pin(p_user uuid, p_hash bytea, p_salt bytea, p_params jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_done uuid;
begin
  if p_user is null or p_hash is null or p_salt is null or octet_length(p_hash) not between 32 and 64 or octet_length(p_salt) not between 16 and 64
     or p_params is null or p_params ->> 'algorithm' is distinct from 'scrypt' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  insert into public.history_pins (user_id, pin_hash, pin_salt, params) values (p_user, p_hash, p_salt, p_params)
  on conflict (user_id) do nothing
  returning user_id into v_done;
  if v_done is null then return jsonb_build_object('ok', false, 'reason', 'exists'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.begin_history_pin_attempt(p_user uuid, p_purpose text, p_policy jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v     public.history_pins%rowtype;
  v_max integer := public.history_pin_setting(p_policy, 'maxAttempts', 5, 3, 10);
  v_id  uuid;
begin
  if p_user is null or p_purpose is null or p_purpose not in ('unlock', 'change') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v from public.history_pins where user_id = p_user for update;
  if v.user_id is null then return jsonb_build_object('ok', false, 'reason', 'no_pin'); end if;
  if v.locked_until is not null and v.locked_until > now() then return jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after', v.locked_until); end if;
  if v.failed_attempts >= v_max then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'retry_after', public.history_pin_lock(p_user, p_policy));
  end if;
  update public.history_pins set failed_attempts = failed_attempts + 1, updated_at = now() where user_id = p_user;
  delete from public.history_pin_attempts where user_id = p_user and created_at < now() - interval '1 day';
  insert into public.history_pin_attempts (user_id, purpose, expires_at) values (p_user, p_purpose, now() + interval '2 minutes') returning id into v_id;
  return jsonb_build_object('ok', true, 'attempt_id', v_id, 'salt', encode(v.pin_salt, 'hex'), 'params', v.params,
                            'left', greatest(0, v_max - v.failed_attempts - 1));
end;
$$;

create or replace function public.history_pin_check(p_user uuid, p_attempt uuid, p_derived bytea, p_purpose text, p_policy jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v     public.history_pins%rowtype;
  v_att uuid;
  v_max integer := public.history_pin_setting(p_policy, 'maxAttempts', 5, 3, 10);
begin
  select * into v from public.history_pins where user_id = p_user for update;
  if v.user_id is null then return 'no_pin'; end if;
  update public.history_pin_attempts set consumed_at = now()
   where id = p_attempt and user_id = p_user and purpose = p_purpose and consumed_at is null and expires_at > now()
  returning id into v_att;
  if v_att is null then return 'no_attempt'; end if;
  if v.locked_until is not null and v.locked_until > now() then
    update public.history_pin_attempts set outcome = 'locked' where id = v_att;
    return 'locked';
  end if;
  if p_derived is not null and octet_length(p_derived) = octet_length(v.pin_hash) and p_derived = v.pin_hash then
    update public.history_pins set failed_attempts = 0, lock_count = 0, locked_until = null, last_success_at = now(), updated_at = now() where user_id = p_user;
    update public.history_pin_attempts set outcome = 'ok' where id = v_att;
    return 'ok';
  end if;
  update public.history_pin_attempts set outcome = 'failed' where id = v_att;
  update public.history_pins set last_failed_at = now(), updated_at = now() where user_id = p_user;
  if v.failed_attempts >= v_max then perform public.history_pin_lock(p_user, p_policy); end if;
  return 'failed';
end;
$$;

-- a correct PIN opens one unlock session (the token hash comes from the server, never the PIN)
create or replace function public.unlock_private_history(p_user uuid, p_attempt uuid, p_derived bytea, p_token_hash bytea, p_policy jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_check   text;
  v_minutes integer;
  v_id      uuid;
  v_until   timestamptz;
begin
  if p_user is null or p_attempt is null or p_token_hash is null or octet_length(p_token_hash) <> 32 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  v_check := public.history_pin_check(p_user, p_attempt, p_derived, 'unlock', p_policy);
  if v_check <> 'ok' then return jsonb_build_object('ok', false, 'reason', v_check); end if;
  select timeout_minutes into v_minutes from public.history_pins where user_id = p_user;
  v_until := now() + make_interval(mins => coalesce(v_minutes, 5));
  delete from public.history_private_sessions where user_id = p_user and (expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day');
  insert into public.history_private_sessions (user_id, token_hash, expires_at) values (p_user, p_token_hash, v_until) returning id into v_id;
  return jsonb_build_object('ok', true, 'session_id', v_id, 'expires_at', v_until, 'timeout_minutes', coalesce(v_minutes, 5));
end;
$$;

-- is this browser's session live for this member? A live one slides forward by the inactivity timeout.
create or replace function public.private_history_session(p_user uuid, p_session uuid, p_token_hash bytea) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_s       public.history_private_sessions%rowtype;
  v_minutes integer;
  v_until   timestamptz;
begin
  if p_user is null or p_session is null or p_token_hash is null then return jsonb_build_object('ok', false); end if;
  select * into v_s from public.history_private_sessions where id = p_session for update;
  if v_s.id is null or v_s.user_id <> p_user or v_s.token_hash <> p_token_hash or v_s.revoked_at is not null or v_s.expires_at <= now() then
    return jsonb_build_object('ok', false);
  end if;
  select timeout_minutes into v_minutes from public.history_pins where user_id = p_user;
  if v_minutes is null then return jsonb_build_object('ok', false); end if;
  v_until := now() + make_interval(mins => v_minutes);
  update public.history_private_sessions set last_used_at = now(), expires_at = v_until where id = p_session;
  return jsonb_build_object('ok', true, 'expires_at', v_until, 'timeout_minutes', v_minutes);
end;
$$;

-- Lock: this session, or every session of the member (p_session null)
create or replace function public.lock_private_history(p_user uuid, p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return jsonb_build_object('ok', false); end if;
  update public.history_private_sessions set revoked_at = now()
   where user_id = p_user and revoked_at is null and (p_session is null or id = p_session);
  return jsonb_build_object('ok', true);
end;
$$;

-- Lock from a browser whose sign-in is already gone (the sign-out beacon can land after the auth cookie is cleared):
-- the session id comes only from that browser's httpOnly cookie, and this can only END a session, never open one
create or replace function public.revoke_private_history_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_session is null then return jsonb_build_object('ok', false); end if;
  update public.history_private_sessions set revoked_at = now() where id = p_session and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.set_history_private_timeout(p_user uuid, p_minutes integer) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_minutes is null or p_minutes not between 1 and 60 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  update public.history_pins set timeout_minutes = p_minutes, updated_at = now() where user_id = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_pin'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.change_history_pin(p_user uuid, p_attempt uuid, p_current bytea, p_hash bytea, p_salt bytea, p_params jsonb, p_policy jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_check text;
begin
  if p_hash is null or p_salt is null or octet_length(p_hash) not between 32 and 64 or octet_length(p_salt) not between 16 and 64
     or p_params is null or p_params ->> 'algorithm' is distinct from 'scrypt' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_check := public.history_pin_check(p_user, p_attempt, p_current, 'change', p_policy);
  if v_check <> 'ok' then return jsonb_build_object('ok', false, 'reason', v_check); end if;
  update public.history_pins set pin_hash = p_hash, pin_salt = p_salt, params = p_params, changed_at = now(), updated_at = now() where user_id = p_user;
  update public.history_pin_resets set superseded_at = now() where user_id = p_user and consumed_at is null and superseded_at is null and failed_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.request_history_pin_reset(p_user uuid, p_code_hash bytea, p_policy jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ttl  integer := public.history_pin_setting(p_policy, 'resetTtlMinutes', 10, 5, 30);
  v_hour integer := public.history_pin_setting(p_policy, 'resetMaxPerHour', 3, 1, 10);
  v_n    integer;
begin
  if p_user is null or p_code_hash is null or octet_length(p_code_hash) <> 32 then return jsonb_build_object('ok', true, 'issued', false); end if;
  perform 1 from public.history_pins where user_id = p_user for update;
  if not found then return jsonb_build_object('ok', true, 'issued', false); end if;
  if not exists (select 1 from auth.users where id = p_user and email_confirmed_at is not null) then return jsonb_build_object('ok', true, 'issued', false); end if;
  select count(*) into v_n from public.history_pin_resets where user_id = p_user and created_at > now() - interval '1 hour';
  if v_n >= v_hour then return jsonb_build_object('ok', true, 'issued', false); end if;
  update public.history_pin_resets set superseded_at = now() where user_id = p_user and consumed_at is null and superseded_at is null and failed_at is null;
  insert into public.history_pin_resets (user_id, code_hash, expires_at) values (p_user, p_code_hash, now() + make_interval(mins => v_ttl));
  return jsonb_build_object('ok', true, 'issued', true, 'expires_minutes', v_ttl);
end;
$$;

-- a reset sets the new PIN and ends every unlock session of the member
create or replace function public.complete_history_pin_reset(p_user uuid, p_code_hash bytea, p_hash bytea, p_salt bytea, p_params jsonb, p_policy jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_max integer := public.history_pin_setting(p_policy, 'resetCodeMaxAttempts', 5, 3, 10);
  v_r   public.history_pin_resets%rowtype;
begin
  if p_user is null or p_code_hash is null or octet_length(p_code_hash) <> 32 or p_hash is null or p_salt is null
     or octet_length(p_hash) not between 32 and 64 or octet_length(p_salt) not between 16 and 64 or p_params ->> 'algorithm' is distinct from 'scrypt' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  perform 1 from public.history_pins where user_id = p_user for update;
  select * into v_r from public.history_pin_resets
   where user_id = p_user and consumed_at is null and superseded_at is null and failed_at is null
   for update;
  if v_r.id is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if v_r.expires_at <= now() then
    update public.history_pin_resets set failed_at = now() where id = v_r.id;
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if p_code_hash <> v_r.code_hash then
    update public.history_pin_resets set attempts = attempts + 1, failed_at = case when attempts + 1 >= v_max then now() end where id = v_r.id;
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  update public.history_pin_resets set consumed_at = now() where id = v_r.id;
  update public.history_pins set pin_hash = p_hash, pin_salt = p_salt, params = p_params, failed_attempts = 0, lock_count = 0, locked_until = null, changed_at = now(), updated_at = now()
   where user_id = p_user;
  update public.history_pin_attempts set consumed_at = now(), outcome = 'reset' where user_id = p_user and consumed_at is null;
  update public.history_private_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
begin
  execute 'revoke all on function public.history_pin_setting(jsonb, text, integer, integer, integer) from public, anon, authenticated';
  execute 'revoke all on function public.history_pin_lock(uuid, jsonb) from public, anon, authenticated, service_role';
  execute 'revoke all on function public.history_pin_check(uuid, uuid, bytea, text, jsonb) from public, anon, authenticated, service_role';
  execute 'revoke all on function public.history_pin_status(uuid) from public, anon, authenticated';
  execute 'revoke all on function public.set_history_pin(uuid, bytea, bytea, jsonb) from public, anon, authenticated';
  execute 'revoke all on function public.begin_history_pin_attempt(uuid, text, jsonb) from public, anon, authenticated';
  execute 'revoke all on function public.unlock_private_history(uuid, uuid, bytea, bytea, jsonb) from public, anon, authenticated';
  execute 'revoke all on function public.private_history_session(uuid, uuid, bytea) from public, anon, authenticated';
  execute 'revoke all on function public.lock_private_history(uuid, uuid) from public, anon, authenticated';
  execute 'revoke all on function public.revoke_private_history_session(uuid) from public, anon, authenticated';
  execute 'revoke all on function public.set_history_private_timeout(uuid, integer) from public, anon, authenticated';
  execute 'revoke all on function public.change_history_pin(uuid, uuid, bytea, bytea, bytea, jsonb, jsonb) from public, anon, authenticated';
  execute 'revoke all on function public.request_history_pin_reset(uuid, bytea, jsonb) from public, anon, authenticated';
  execute 'revoke all on function public.complete_history_pin_reset(uuid, bytea, bytea, bytea, jsonb, jsonb) from public, anon, authenticated';
  execute 'grant execute on function public.history_pin_status(uuid) to service_role';
  execute 'grant execute on function public.set_history_pin(uuid, bytea, bytea, jsonb) to service_role';
  execute 'grant execute on function public.begin_history_pin_attempt(uuid, text, jsonb) to service_role';
  execute 'grant execute on function public.unlock_private_history(uuid, uuid, bytea, bytea, jsonb) to service_role';
  execute 'grant execute on function public.private_history_session(uuid, uuid, bytea) to service_role';
  execute 'grant execute on function public.lock_private_history(uuid, uuid) to service_role';
  execute 'grant execute on function public.revoke_private_history_session(uuid) to service_role';
  execute 'grant execute on function public.set_history_private_timeout(uuid, integer) to service_role';
  execute 'grant execute on function public.change_history_pin(uuid, uuid, bytea, bytea, bytea, jsonb, jsonb) to service_role';
  execute 'grant execute on function public.request_history_pin_reset(uuid, bytea, jsonb) to service_role';
  execute 'grant execute on function public.complete_history_pin_reset(uuid, bytea, bytea, bytea, jsonb, jsonb) to service_role';
end;
$$;
