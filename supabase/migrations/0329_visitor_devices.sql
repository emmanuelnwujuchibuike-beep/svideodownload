-- ═══════════════════════════════════════════════════════════════════════════
--  0329 — every device and network a visitor uses, and banning anyone from the admin (2026-11-27)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-27 (screenshot of Admin -> signed-in members): "doesn't show near enough details of each user.
-- What I said when building that was to show all details, device IP for banning just like how the app ratings
-- banning does, time spent on the app before going off, interaction of each page, all device ID and IP, and
-- location, network and all device details, and live activity should also have same details and banning for all
-- users including anonymous users."
--
-- 1. visitor_devices — one row per (visitor, device id, network address, browser). Written by track_events, the
--    function every analytics batch already calls (0172/0173), so there is no new request and no Vercel hop:
--      ip, user_agent   read from the REQUEST itself (request.headers), never from the payload
--      device_id, fingerprint, details, network
--                       the browser's own signals (lib/security/device-signals.ts, the ones the rating ban uses),
--                       attached once per batch as device_ctx on the first event
--      country / region / city   the session context the events already carry
--    first_seen / last_seen / seen_count say when and how often. One upsert per BATCH, not per event.
-- 2. app_bans.subject — "user:<uuid>" or "visitor:<id>": the person an admin banned from the people pages, so the
--    ban can be shown and lifted as one, exactly as rating_id does for a rating ban. The fetch check (app-bans.ts)
--    is unchanged: it matches account, device id, fingerprint, and the address only together with the browser.
--
-- Both tables are server-only: RLS on, no policy (only the service role reads or writes them).
-- No semicolon inside any quoted string or comment. Plain DDL first, the dollar-quoted function LAST.

create table if not exists public.visitor_devices (
  id           uuid primary key default gen_random_uuid(),
  sig          text not null,
  visitor_id   text not null,
  user_id      uuid references auth.users (id) on delete set null,
  device_id    text,
  fingerprint  text,
  ip           text,
  user_agent   text,
  network      jsonb,
  details      jsonb,
  country      text,
  region       text,
  city         text,
  first_seen   timestamptz not null default now(),
  last_seen    timestamptz not null default now(),
  seen_count   integer not null default 1,
  constraint visitor_devices_sizes_chk check (
    length(sig) <= 64
    and length(visitor_id) <= 64
    and (device_id is null or length(device_id) <= 64)
    and (fingerprint is null or length(fingerprint) <= 128)
    and (ip is null or length(ip) <= 64)
    and (user_agent is null or length(user_agent) <= 512)
    and (network is null or pg_column_size(network) <= 1024)
    and (details is null or pg_column_size(details) <= 4096)
  )
);

create unique index if not exists visitor_devices_sig_key on public.visitor_devices (sig);
create index if not exists visitor_devices_user_idx on public.visitor_devices (user_id, last_seen desc) where user_id is not null;
create index if not exists visitor_devices_visitor_idx on public.visitor_devices (visitor_id, last_seen desc);
create index if not exists visitor_devices_seen_idx on public.visitor_devices (last_seen desc);

alter table public.visitor_devices enable row level security;
-- no policy: the service role only (the admin people pages and the ban)

comment on table public.visitor_devices is '0329: every device, network address and browser a visitor (signed in or not) was seen with, for the admin people pages and banning. Written by track_events.';

alter table public.app_bans add column if not exists subject text;
alter table public.app_bans drop constraint if exists app_bans_subject_chk;
alter table public.app_bans add constraint app_bans_subject_chk check (subject is null or length(subject) <= 80);
create index if not exists app_bans_subject_idx on public.app_bans (subject) where lifted_at is null;

-- ---------------------------------------------------------------------
-- track_events, as 0173 left it, plus the device upsert at the end.
-- The upsert runs in its OWN block: a failure there is a warning, never a lost batch of events.
-- ---------------------------------------------------------------------
create or replace function public.track_events(p_events jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $track_events$
declare
  v_uid     uuid        := auth.uid();
  v_now     timestamptz := now();
  v_count   integer     := 0;
  v_first   jsonb;
  v_ctx     jsonb;
  v_headers json;
  v_ip      text;
  v_ua      text;
  v_visitor text;
  v_device  text;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  if jsonb_array_length(p_events) = 0 or jsonb_array_length(p_events) > 50 then
    return 0;
  end if;

  insert into public.analytics_events (
    event_id, event_type, visitor_id, session_id, user_id, download_id,
    occurred_at, received_at, path, referrer,
    country, region, city, device, browser, os, is_bot,
    feature, properties
  )
  select
    (e->>'event_id')::uuid,
    e->>'event_type',
    left(e->>'visitor_id', 64),
    left(e->>'session_id', 64),
    v_uid,
    case
      when e->>'download_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then (e->>'download_id')::uuid
    end,
    greatest(
      least(
        coalesce(
          case when e->>'occurred_at' ~ '^\d{4}-\d{2}-\d{2}T' then (e->>'occurred_at')::timestamptz end,
          v_now
        ),
        v_now
      ),
      v_now - interval '24 hours'
    ),
    v_now,
    left(e->>'path', 512),
    left(e->>'referrer', 1024),
    left(e->>'country', 8),
    left(e->>'region', 16),
    left(e->>'city', 128),
    left(e->>'device', 32),
    left(e->>'browser', 64),
    left(e->>'os', 64),
    coalesce(e->>'is_bot', '') = 'true',
    left(e->>'feature', 32),
    coalesce(
      case when jsonb_typeof(e->'properties') = 'object' then e->'properties' end,
      '{}'::jsonb
    )
  from jsonb_array_elements(p_events) as e
  where e ? 'event_id'
    and e ? 'event_type'
    and (e->>'visitor_id') is not null
    and (e->>'session_id') is not null
    and e->>'event_type' ~ '^[a-z][a-z0-9_]{2,63}$'
    and e->>'event_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  on conflict (event_id) do nothing;

  get diagnostics v_count = row_count;

  -- 0329: who sent this batch — the device and the network it came from
  begin
    v_first := p_events->0;
    v_visitor := left(v_first->>'visitor_id', 64);
    if v_visitor is not null and coalesce(v_first->>'is_bot', '') <> 'true' then
      v_ctx := case when jsonb_typeof(v_first->'device_ctx') = 'object' then v_first->'device_ctx' end;
      begin
        v_headers := nullif(current_setting('request.headers', true), '')::json;
      exception when others then
        v_headers := null;
      end;
      v_ip := left(nullif(trim(coalesce(v_headers->>'cf-connecting-ip', v_headers->>'x-real-ip', split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1))), ''), 64);
      v_ua := left(v_headers->>'user-agent', 512);
      v_device := case when (v_ctx->>'device_id') ~ '^[0-9A-Za-z-]{8,64}$' then v_ctx->>'device_id' end;

      insert into public.visitor_devices as d (
        sig, visitor_id, user_id, device_id, fingerprint, ip, user_agent, network, details, country, region, city
      ) values (
        md5(v_visitor || '|' || coalesce(v_device, '') || '|' || coalesce(v_ip, '') || '|' || coalesce(v_ua, '')),
        v_visitor,
        v_uid,
        v_device,
        case when (v_ctx->>'fingerprint') ~ '^[0-9a-f]{16,128}$' then v_ctx->>'fingerprint' end,
        v_ip,
        v_ua,
        case when jsonb_typeof(v_ctx->'network') = 'object' and pg_column_size(v_ctx->'network') <= 1024 then v_ctx->'network' end,
        case when jsonb_typeof(v_ctx->'details') = 'object' and pg_column_size(v_ctx->'details') <= 4096 then v_ctx->'details' end,
        left(v_first->>'country', 8),
        left(v_first->>'region', 16),
        left(v_first->>'city', 128)
      )
      on conflict (sig) do update set
        last_seen   = v_now,
        seen_count  = d.seen_count + 1,
        user_id     = coalesce(excluded.user_id, d.user_id),
        fingerprint = coalesce(excluded.fingerprint, d.fingerprint),
        network     = coalesce(excluded.network, d.network),
        details     = coalesce(excluded.details, d.details),
        country     = coalesce(excluded.country, d.country),
        region      = coalesce(excluded.region, d.region),
        city        = coalesce(excluded.city, d.city);
    end if;
  exception when others then
    raise warning 'track_events device upsert failed: % / %', sqlstate, sqlerrm;
  end;

  return v_count;
exception
  when others then
    raise warning 'track_events failed: % / %', sqlstate, sqlerrm;
    return 0;
end;
$track_events$;
