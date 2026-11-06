-- ═══════════════════════════════════════════════════════════════════════════
--  0325 — Advertising for small businesses (2026-11-06)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner brief, 2026-11-06: make it easy and low-risk for small businesses to start advertising. Extends the ad platform
-- (0195 onward) and rebuilds nothing. Owner decisions the same day: current prices stay, our pages show USD only with the
-- existing checkout conversion kept behind them, a campaign using the trial waits for an admin, and house ads only fill a
-- slot the ad networks left empty.
--
--   Trial credit        ad_trial_claims. total_amount_minor stays what is really charged, so a refund and a commission are
--                       worked out from real money only. A fully free campaign is settled by ad_trial_settle, no provider.
--   Location targeting  ad_campaigns.target_locations, shipped in the serving snapshot. Empty = everywhere.
--   Audience stats      ad_audience_stats, one row refreshed daily by the hourly housekeeping. Bots excluded. Locations
--                       only from geo_reliable_since: rows before the location fix hold Cloudflare's server, not the visitor.
--   Case studies        ad_case_studies, admin-managed. The section stays hidden until one is published.
--   House ads           ad_house_daily, counted apart from paid ads.
--   Creator referrals   ad_referral_codes, ad_referrals, ad_referral_commissions. A commission is created from the verified
--                       payment row, held, then paid into the SUB balance and withdrawn the existing way. A free trial makes
--                       no payment row, so it can never earn one.
--   End of campaign     ad_campaigns.end_summary_sent_at, so the summary goes out once.
--
-- Depends on 0195-0246, 0271 and 0317. Safe to run twice. No semicolon inside any quoted string. Plain statements first,
-- then every dollar-quoted block, triggers and grants included.

alter table public.ad_platform_settings add column if not exists trial_enabled boolean not null default true;
alter table public.ad_platform_settings add column if not exists trial_credit_minor integer not null default 800;
alter table public.ad_platform_settings add column if not exists referral_enabled boolean not null default true;
alter table public.ad_platform_settings add column if not exists referral_commission_bp integer not null default 1500;
alter table public.ad_platform_settings add column if not exists referral_window_days integer not null default 90;
alter table public.ad_platform_settings add column if not exists referral_hold_days integer not null default 14;
alter table public.ad_platform_settings add column if not exists geo_reliable_since timestamptz not null default now();
alter table public.ad_platform_settings drop constraint if exists ad_platform_settings_growth_chk;
alter table public.ad_platform_settings add constraint ad_platform_settings_growth_chk check (
  trial_credit_minor between 0 and 100000 and referral_commission_bp between 0 and 5000
  and referral_window_days between 1 and 730 and referral_hold_days between 0 and 180);

alter table public.ad_campaigns add column if not exists trial_credit_minor bigint not null default 0;
alter table public.ad_campaigns add column if not exists target_locations jsonb not null default '[]'::jsonb;
alter table public.ad_campaigns add column if not exists end_summary_sent_at timestamptz;
alter table public.ad_campaigns add column if not exists copied_from uuid;
alter table public.ad_campaigns drop constraint if exists ad_campaigns_trial_chk;
alter table public.ad_campaigns add constraint ad_campaigns_trial_chk check (trial_credit_minor >= 0);
alter table public.ad_campaigns drop constraint if exists ad_campaigns_targets_chk;
alter table public.ad_campaigns add constraint ad_campaigns_targets_chk check (jsonb_typeof(target_locations) = 'array' and jsonb_array_length(target_locations) <= 50);
alter table public.ad_campaigns drop constraint if exists ad_campaigns_method_chk;
alter table public.ad_campaigns add constraint ad_campaigns_method_chk check (payment_method is null or payment_method in ('credits', 'paystack', 'flutterwave', 'bachs', 'trial')) not valid;
alter table public.ad_campaigns validate constraint ad_campaigns_method_chk;
-- campaigns that already ended were told at the time: only campaigns ending from now on get a summary
update public.ad_campaigns set end_summary_sent_at = now() where end_summary_sent_at is null and status in ('expired', 'completed', 'removed', 'rejected', 'cancelled');

create table if not exists public.ad_trial_claims (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  application_id uuid not null,
  credit_minor   bigint not null,
  email_norm     text not null,
  phone          text,
  device_id      text,
  fingerprint    text,
  flags          text[] not null default '{}'::text[],
  status         text not null default 'reserved',
  created_at     timestamptz not null default now(),
  used_at        timestamptz,
  released_at    timestamptz,
  constraint ad_trial_claims_status_chk check (status in ('reserved', 'used', 'released')),
  constraint ad_trial_claims_credit_chk check (credit_minor > 0)
);
create unique index if not exists ad_trial_claims_user_uidx on public.ad_trial_claims (user_id) where status <> 'released';
create unique index if not exists ad_trial_claims_email_uidx on public.ad_trial_claims (email_norm) where status <> 'released';
create unique index if not exists ad_trial_claims_phone_uidx on public.ad_trial_claims (phone) where phone is not null and status <> 'released';
create index if not exists ad_trial_claims_device_idx on public.ad_trial_claims (device_id) where device_id is not null;
create index if not exists ad_trial_claims_print_idx on public.ad_trial_claims (fingerprint) where fingerprint is not null;
create index if not exists ad_trial_claims_app_idx on public.ad_trial_claims (application_id);
alter table public.ad_trial_claims enable row level security;
revoke all on public.ad_trial_claims from public, anon, authenticated;
comment on table public.ad_trial_claims is '0325: one free first-campaign credit per account and per verified email or phone. A duplicate device is flagged for the admin, not refused.';

create table if not exists public.ad_audience_stats (
  id                 boolean primary key default true,
  computed_at        timestamptz not null default now(),
  active_visitors_30d bigint not null default 0,
  views_30d          bigint not null default 0,
  views_daily        bigint not null default 0,
  location_views     bigint not null default 0,
  countries          jsonb not null default '[]'::jsonb,
  cities             jsonb not null default '[]'::jsonb,
  constraint ad_audience_stats_one_chk check (id)
);
alter table public.ad_audience_stats enable row level security;
revoke all on public.ad_audience_stats from public, anon, authenticated;
comment on table public.ad_audience_stats is '0325: measured audience for the Advertise page, one row refreshed daily. Read by the server, which hides any figure too small to show.';

create table if not exists public.ad_case_studies (
  id            uuid primary key default gen_random_uuid(),
  business_name text not null,
  headline      text not null,
  body          text not null,
  result_label  text,
  image_url     text,
  link_url      text,
  sort_order    integer not null default 0,
  published     boolean not null default false,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint ad_case_studies_text_chk check (
    char_length(btrim(business_name)) between 1 and 80 and char_length(btrim(headline)) between 1 and 120
    and char_length(btrim(body)) between 1 and 800 and coalesce(char_length(result_label), 0) <= 80)
);
alter table public.ad_case_studies enable row level security;
revoke all on public.ad_case_studies from public, anon, authenticated;
comment on table public.ad_case_studies is '0325: advertiser case studies written by an admin. The Advertise page shows the section only when at least one is published.';

create table if not exists public.ad_house_daily (
  day         date not null,
  slot_id     text not null,
  impressions bigint not null default 0,
  clicks      bigint not null default 0,
  primary key (day, slot_id)
);
alter table public.ad_house_daily enable row level security;
revoke all on public.ad_house_daily from public, anon, authenticated;
comment on table public.ad_house_daily is '0325: Frenzsave house ad impressions and clicks per day and slot. Kept apart from paid campaign stats.';

create table if not exists public.ad_referral_codes (
  user_id    uuid primary key,
  code       text not null,
  created_at timestamptz not null default now(),
  constraint ad_referral_codes_code_chk check (code ~ '^[A-Z0-9]{6,16}$')
);
create unique index if not exists ad_referral_codes_code_uidx on public.ad_referral_codes (code);
alter table public.ad_referral_codes enable row level security;
revoke all on public.ad_referral_codes from public, anon, authenticated;
comment on table public.ad_referral_codes is '0325: a creator''s referral code for advertisers.';

create table if not exists public.ad_referrals (
  advertiser_user_id uuid primary key,
  referrer_id        uuid not null,
  code               text not null,
  attributed_at      timestamptz not null default now(),
  window_ends_at     timestamptz not null,
  constraint ad_referrals_self_chk check (advertiser_user_id <> referrer_id)
);
create index if not exists ad_referrals_referrer_idx on public.ad_referrals (referrer_id, attributed_at desc);
alter table public.ad_referrals enable row level security;
revoke all on public.ad_referrals from public, anon, authenticated;
comment on table public.ad_referrals is '0325: which creator referred an advertiser. The first referral stands, and only an account that has never paid for an ad can be referred.';

create table if not exists public.ad_referral_commissions (
  id                 uuid primary key default gen_random_uuid(),
  referrer_id        uuid not null,
  advertiser_user_id uuid not null,
  payment_reference  text not null,
  base_minor         bigint not null,
  rate_bp            integer not null,
  commission_minor   bigint not null,
  status             text not null default 'pending',
  credit_seq         integer not null default 0,
  available_at       timestamptz not null,
  paid_at            timestamptz,
  reversed_at        timestamptz,
  reversal_reason    text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ad_referral_commissions_status_chk check (status in ('pending', 'paid', 'reversed')),
  constraint ad_referral_commissions_money_chk check (base_minor > 0 and commission_minor >= 0 and rate_bp between 0 and 5000)
);
create unique index if not exists ad_referral_commissions_ref_uidx on public.ad_referral_commissions (payment_reference);
create index if not exists ad_referral_commissions_referrer_idx on public.ad_referral_commissions (referrer_id, created_at desc);
create index if not exists ad_referral_commissions_due_idx on public.ad_referral_commissions (available_at) where status = 'pending';
alter table public.ad_referral_commissions enable row level security;
revoke all on public.ad_referral_commissions from public, anon, authenticated;
comment on table public.ad_referral_commissions is '0325: commission on a referred advertiser''s verified payment, in USD cents. One per payment. A marketing expense, never taken from the advertiser.';

alter table public.sub_ledger drop constraint if exists sub_ledger_kind_chk;
alter table public.sub_ledger add constraint sub_ledger_kind_chk
  check (kind in ('earning', 'release', 'withdrawal_hold', 'withdrawal_paid', 'withdrawal_return', 'clawback', 'adjustment', 'withdrawal_reversed', 'dispute_restore', 'affiliate_commission', 'affiliate_reversal', 'ad_referral_commission', 'ad_referral_reversal'));

-- ── copied whole from the migration that last defined them, with one addition each ─────────────────────────────

create or replace function public.ad_campaigns_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_adv text;
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    -- the money record is written once and never rewritten
    if old.payment_verified_at is not null and (
         new.payment_verified_at is distinct from old.payment_verified_at
      or new.payment_reference is distinct from old.payment_reference
      or new.total_amount_minor is distinct from old.total_amount_minor
      or new.currency is distinct from old.currency
      -- 0240: what was bought is frozen with the payment
      or new.pricing_model is distinct from old.pricing_model
      or new.target_views is distinct from old.target_views
      -- 0325: so is the free credit that was applied
      or new.trial_credit_minor is distinct from old.trial_credit_minor) then
      raise exception 'ad campaign payment record is immutable';
    end if;
  end if;
  if new.status = 'active' then
    if new.payment_verified_at is null then
      raise exception 'ad campaign cannot be active without a verified payment';
    end if;
    select status into v_adv from public.advertisers where id = new.advertiser_id;
    if v_adv is distinct from 'active' then
      raise exception 'ad campaign cannot be active while its advertiser is %', coalesce(v_adv, 'missing');
    end if;
    if new.start_at is null or new.end_at is null then
      raise exception 'ad campaign cannot be active without a start and an end';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.activate_ad_campaign(p_campaign uuid, p_actor uuid, p_actor_role text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c            public.ad_campaigns%rowtype;
  v_adv        text;
  v_pl_enabled boolean;
  v_fmt_code   text;
  v_fmt_on     boolean;
  v_slots      integer;
  v_slot       integer;
  v_flags      text[] := '{}'::text[];
  v_start      timestamptz;
  v_end        timestamptz;
  v_count      integer;
  v_first      boolean;
begin
  if p_actor_role not in ('system', 'admin') then return jsonb_build_object('ok', false, 'reason', 'not_permitted'); end if;
  select * into c from public.ad_campaigns where id = p_campaign for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if c.status = 'active' then return jsonb_build_object('ok', true, 'already_active', true); end if;
  if c.status not in ('paid', 'validating', 'paused') then return jsonb_build_object('ok', false, 'reason', 'bad_status', 'status', c.status); end if;
  if c.payment_verified_at is null then return jsonb_build_object('ok', false, 'reason', 'payment_unverified'); end if;
  v_first := c.status in ('paid', 'validating');

  select status into v_adv from public.advertisers where id = c.advertiser_id;
  if v_adv is distinct from 'active' then v_flags := v_flags || 'advertiser_not_active'::text; end if;

  select p.enabled, p.format_code, f.enabled, coalesce(f.slot_count, s.default_slot_count)
    into v_pl_enabled, v_fmt_code, v_fmt_on, v_slots
    from public.ad_placements p
    join public.ad_formats f on f.code = p.format_code
    cross join public.ad_platform_settings s
   where p.id = c.placement_id;
  if not coalesce(v_pl_enabled, false) then v_flags := v_flags || 'placement_disabled'::text; end if;
  if not coalesce(v_fmt_on, false) then v_flags := v_flags || 'format_disabled'::text; end if;

  select count(*) into v_count from public.ad_creatives where campaign_id = p_campaign and status = 'active';
  if v_count = 0 then v_flags := v_flags || 'no_creative'::text; end if;
  if exists (select 1 from public.ad_creatives where campaign_id = p_campaign and status = 'active' and format_code <> v_fmt_code) then
    v_flags := v_flags || 'format_mismatch'::text;
  end if;
  if exists (select 1 from public.ad_creatives where campaign_id = p_campaign and status = 'active' and validation_status = 'pending') then
    v_flags := v_flags || 'validation_pending'::text;
  end if;
  if exists (select 1 from public.ad_creatives where campaign_id = p_campaign and status = 'active' and validation_status in ('invalid', 'blocked')) then
    v_flags := v_flags || 'creative_invalid'::text;
  end if;
  if exists (select 1 from public.ad_creatives where campaign_id = p_campaign and status = 'active' and url_validation_status = 'blocked') then
    v_flags := v_flags || 'destination_not_valid'::text;
  end if;
  -- 0210: a safety 'review' no longer holds activation (owner: go live automatically) - it stays in the admin queue
  -- 0240: a views target the capacity check sent to a person waits for an admin (an admin's own activation is the approval)
  if v_first and p_actor_role = 'system' and c.pricing_model = 'views_based'
     and (c.price_snapshot -> 'capacity' ->> 'decision') = 'review' then
    v_flags := v_flags || 'capacity_review'::text;
  end if;

  -- 0325 (owner, 2026-11-06): a campaign using the free trial credit waits for an admin. An admin's own activation is the approval.
  if v_first and p_actor_role = 'system' and coalesce(c.trial_credit_minor, 0) > 0 then
    v_flags := v_flags || 'trial_review'::text;
    if exists (select 1 from public.ad_trial_claims t where t.application_id = coalesce(c.application_id, c.id) and 'duplicate_device' = any(t.flags)) then
      v_flags := v_flags || 'trial_duplicate_device'::text;
    end if;
  end if;

  -- 0242: a delivery held for an admin is never resumed or expired here - the admin resolves it
  if c.pricing_model = 'views_based' and exists (select 1 from public.ad_campaign_delivery where campaign_id = p_campaign and phase = 'review') then
    return jsonb_build_object('ok', false, 'reason', 'delivery_review');
  end if;

  -- 0240: a views campaign resumed after its deadline is extended, fulfilled or closed by the delivery rule first
  if not v_first and c.pricing_model = 'views_based' and c.end_at is not null and c.end_at <= now() then
    perform public.ad_views_deadline(p_campaign);
    select * into c from public.ad_campaigns where id = p_campaign;
    if c.status not in ('active', 'paused') then return jsonb_build_object('ok', false, 'reason', c.status); end if;
  end if;

  if not v_first and c.end_at is not null and c.end_at <= now() then
    update public.ad_campaigns set status = 'expired' where id = p_campaign;
    insert into public.ad_campaign_events (campaign_id, kind, from_status, to_status, actor_id, actor_role)
    values (p_campaign, 'campaign_expired', c.status, 'expired', p_actor, p_actor_role);
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  if cardinality(v_flags) = 0 and v_first then
    -- a free slot: one that is open, or whose holder is no longer live
    perform pg_advisory_xact_lock(hashtext('ad-slots:' || c.placement_id::text));
    select n into v_slot
      from generate_series(1, v_slots) n
     where not exists (
       select 1 from public.ad_slots sl
         join public.ad_campaigns o on o.id = sl.campaign_id
        where sl.placement_id = c.placement_id and sl.slot_number = n and o.id <> p_campaign
          and o.status in ('paid', 'validating', 'active', 'paused')
          and (o.end_at is null or o.end_at > now()))
       and not exists (
       select 1 from public.ad_slots sl
        where sl.placement_id = c.placement_id and sl.slot_number = n and sl.status = 'disabled')
     order by n
     limit 1;
    if v_slot is null then v_flags := v_flags || 'placement_full'::text; end if;
  end if;

  if cardinality(v_flags) > 0 then
    -- 0204: a PAUSED campaign that fails a check stays paused with its reasons.
    -- 0195 moved it to validating, and the next activation then treated it as
    -- new - a second slot and fresh dates. Only a first activation waits in validating.
    if v_first and c.status <> 'validating' then
      update public.ad_campaigns set status = 'validating', review_flags = v_flags where id = p_campaign;
    else
      update public.ad_campaigns set review_flags = v_flags where id = p_campaign;
    end if;
    insert into public.ad_campaign_events (campaign_id, kind, from_status, to_status, actor_id, actor_role, reason)
    values (p_campaign, 'flagged', c.status, case when v_first then 'validating' else c.status end, p_actor, p_actor_role, array_to_string(v_flags, ','));
    return jsonb_build_object('ok', false, 'reason', 'flagged', 'flags', to_jsonb(v_flags));
  end if;

  if v_first then
    insert into public.ad_slots (placement_id, slot_number, campaign_id, status)
    values (c.placement_id, v_slot, p_campaign, 'assigned')
    on conflict (placement_id, slot_number) do update set campaign_id = excluded.campaign_id, status = 'assigned', updated_at = now();
    -- auto_start: live the moment it is valid. Otherwise at its scheduled start, never in the past.
    v_start := case when c.auto_start or c.start_at is null then now() else greatest(now(), c.start_at) end;
    v_end := v_start + make_interval(days => coalesce(c.duration_days, 0) + coalesce(c.extra_days, 0));
    update public.ad_campaigns
       set status = 'active', start_at = v_start, end_at = v_end, activated_at = now(), review_flags = '{}'::text[],
           started_at = case when v_start <= now() then now() end
     where id = p_campaign;
  else
    update public.ad_campaigns set status = 'active', review_flags = '{}'::text[] where id = p_campaign;
  end if;
  insert into public.ad_campaign_events (campaign_id, kind, from_status, to_status, actor_id, actor_role)
  values (p_campaign, case when v_first then 'activated' else 'resumed' end, c.status, 'active', p_actor, p_actor_role);
  if v_first and v_start <= now() then
    insert into public.ad_campaign_events (campaign_id, kind, to_status, actor_role) values (p_campaign, 'campaign_started', 'active', 'system');
  end if;
  return jsonb_build_object('ok', true, 'slot', v_slot, 'start_at', coalesce(v_start, c.start_at), 'end_at', coalesce(v_end, c.end_at));
end;
$$;

create or replace function public.ad_serving_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'settings', (select jsonb_build_object('ads_enabled', s.ads_enabled, 'default_slot_count', s.default_slot_count)
                   from public.ad_platform_settings s where s.id),
    'formats', coalesce((select jsonb_agg(jsonb_build_object(
        'code', f.code, 'media_types', f.media_types, 'width', f.width, 'height', f.height,
        'rotation_seconds', f.rotation_seconds, 'slot_count', f.slot_count,
        'no_consecutive_repeat', f.no_consecutive_repeat, 'max_duration_seconds', f.max_duration_seconds,
        'max_file_bytes', f.max_file_bytes, 'max_width', f.max_width, 'max_height', f.max_height,
        'min_gap_seconds', f.min_gap_seconds, 'enabled', f.enabled) order by f.sort_order)
      from public.ad_formats f), '[]'::jsonb),
    'placements', coalesce((select jsonb_agg(jsonb_build_object(
        'code', p.code, 'format_code', p.format_code, 'page_scope', p.page_scope,
        'enabled', p.enabled, 'priority', p.priority) order by p.sort_order)
      from public.ad_placements p), '[]'::jsonb),
    'campaigns', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'placement_code', p.code, 'status', c.status,
        'payment_verified', c.payment_verified_at is not null,
        'advertiser_status', a.status,
        -- 0244: the brand THIS campaign was applied under; the account's latest name only for a campaign from before 0244
        'advertiser_name', coalesce(nullif(left(btrim(c.brand_name), 60), ''), a.display_name),
        'start_at', c.start_at, 'end_at', c.end_at, 'target_pages', c.target_pages,
        -- 0325: where this campaign may show. Empty = everywhere.
        'target_locations', c.target_locations,
        'slot_number', (select min(sl.slot_number) from public.ad_slots sl
                         where sl.campaign_id = c.id and sl.placement_id = c.placement_id and sl.status = 'assigned'),
        'creatives', coalesce((select jsonb_agg(jsonb_build_object(
            'id', cr.id, 'format_code', cr.format_code, 'media_type', cr.media_type,
            'media_url', cr.media_url, 'thumbnail_url', cr.thumbnail_url,
            'destination_url', cr.destination_url, 'headline', cr.headline, 'description', cr.description,
            'duration_seconds', cr.duration_seconds, 'width', cr.width, 'height', cr.height,
            'file_size_bytes', cr.file_size_bytes, 'status', cr.status,
            'validation_status', cr.validation_status, 'url_validation_status', cr.url_validation_status)
            order by cr.created_at)
          from public.ad_creatives cr where cr.campaign_id = c.id and cr.status = 'active'), '[]'::jsonb))
        order by c.activated_at)
      from public.ad_campaigns c
      join public.ad_placements p on p.id = c.placement_id
      join public.advertisers a on a.id = c.advertiser_id
     where c.status = 'active' and c.payment_verified_at is not null
       and a.status = 'active' and c.end_at > now()), '[]'::jsonb)
  );
$$;

-- ── the trial credit ───────────────────────────────────────────────────────────────────────────────────────────

-- one mailbox, however it is dressed up: case, a plus tag, and the dots Gmail ignores
create or replace function public.ad_email_norm(p_email text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v_local  text;
  v_domain text;
begin
  if p_email is null or position('@' in p_email) = 0 then return null; end if;
  v_local := split_part(lower(btrim(p_email)), '@', 1);
  v_domain := split_part(lower(btrim(p_email)), '@', 2);
  v_local := split_part(v_local, '+', 1);
  if v_domain in ('gmail.com', 'googlemail.com') then
    v_local := replace(v_local, '.', '');
    v_domain := 'gmail.com';
  end if;
  return v_local || '@' || v_domain;
end;
$$;

-- may this account have the credit? Reads only. p_application: the application it may already be reserved for.
create or replace function public.ad_trial_status(p_user uuid, p_application uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s        record;
  v_email  text;
  v_conf   timestamptz;
  v_phone  text;
  v_pconf  timestamptz;
begin
  select trial_enabled, trial_credit_minor into s from public.ad_platform_settings where id;
  if not coalesce(s.trial_enabled, false) or coalesce(s.trial_credit_minor, 0) <= 0 then return jsonb_build_object('eligible', false, 'reason', 'trial_off'); end if;
  select email, email_confirmed_at, phone, phone_confirmed_at into v_email, v_conf, v_phone, v_pconf from auth.users where id = p_user;
  if v_email is null or v_conf is null then return jsonb_build_object('eligible', false, 'reason', 'email_unverified', 'credit_minor', s.trial_credit_minor); end if;
  -- a free trial that was rejected before it ran does not stop them being new: they fix the ad and try again
  if exists (select 1 from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id where a.user_id = p_user and c.payment_verified_at is not null and not (c.payment_method = 'trial' and c.status = 'rejected')) then
    return jsonb_build_object('eligible', false, 'reason', 'not_new');
  end if;
  if exists (select 1 from public.ad_trial_claims where user_id = p_user and status = 'used') then return jsonb_build_object('eligible', false, 'reason', 'already_used'); end if;
  if exists (select 1 from public.ad_trial_claims where email_norm = public.ad_email_norm(v_email) and user_id <> p_user and status <> 'released') then
    return jsonb_build_object('eligible', false, 'reason', 'email_used');
  end if;
  if v_pconf is not null and v_phone is not null and exists (select 1 from public.ad_trial_claims where phone = v_phone and user_id <> p_user and status <> 'released') then
    return jsonb_build_object('eligible', false, 'reason', 'phone_used');
  end if;
  return jsonb_build_object('eligible', true, 'credit_minor', s.trial_credit_minor);
end;
$$;

-- Reserve the credit against a just-priced application: total_amount_minor falls by what the credit covers. Called on
-- every submit, straight after the prices are locked, so a re-submit starts from the full price again.
create or replace function public.ad_trial_apply(p_user uuid, p_application uuid, p_device text, p_fingerprint text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_status jsonb;
  v_left   bigint;
  v_take   bigint;
  v_used   bigint := 0;
  v_email  text;
  v_phone  text;
  v_flags  text[] := '{}'::text[];
  v_old    record;
  v_row    record;
begin
  if p_user is null or p_application is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if not exists (select 1 from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id where c.id = p_application and a.user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtext('ad-trial:' || p_user::text));
  perform 1 from public.ad_campaigns where application_id = p_application order by id for update;
  -- the prices were just re-locked at full price: any credit from an earlier submit starts again from nothing
  update public.ad_campaigns set trial_credit_minor = 0 where application_id = p_application and payment_verified_at is null and trial_credit_minor > 0;

  -- reserved for another application of this member that has not paid: it comes back from there first
  for v_old in select * from public.ad_trial_claims where user_id = p_user and status = 'reserved' loop
    if v_old.application_id <> p_application then
      if exists (select 1 from public.ai_topup_attempts where purpose = 'ad_campaign' and item_id = v_old.application_id::text and status in ('pending', 'verification_required')) then
        return jsonb_build_object('ok', true, 'credit_applied', 0, 'reason', 'reserved_elsewhere');
      end if;
      update public.ad_campaigns set total_amount_minor = total_amount_minor + trial_credit_minor, trial_credit_minor = 0
       where application_id = v_old.application_id and payment_verified_at is null and trial_credit_minor > 0;
      update public.ad_payment_quotes set status = 'superseded' where application_id = v_old.application_id and status = 'open';
    end if;
    update public.ad_trial_claims set status = 'released', released_at = now() where id = v_old.id;
  end loop;

  v_status := public.ad_trial_status(p_user, p_application);
  if not coalesce((v_status ->> 'eligible')::boolean, false) then
    return jsonb_build_object('ok', true, 'credit_applied', 0, 'reason', v_status ->> 'reason');
  end if;
  v_left := (v_status ->> 'credit_minor')::bigint;

  -- a guaranteed-views campaign is an obligation to deliver, so the credit never buys one
  for v_row in select id, total_amount_minor from public.ad_campaigns
            where application_id = p_application and payment_verified_at is null and coalesce(pricing_model, 'fixed_period') <> 'views_based'
            order by id loop
    exit when v_left <= 0;
    v_take := least(v_left, coalesce(v_row.total_amount_minor, 0));
    continue when v_take <= 0;
    update public.ad_campaigns set total_amount_minor = total_amount_minor - v_take, trial_credit_minor = v_take where id = v_row.id;
    v_left := v_left - v_take;
    v_used := v_used + v_take;
  end loop;
  if v_used = 0 then return jsonb_build_object('ok', true, 'credit_applied', 0, 'reason', 'nothing_to_cover'); end if;

  select email, case when phone_confirmed_at is not null then phone end into v_email, v_phone from auth.users where id = p_user;
  if (nullif(btrim(coalesce(p_device, '')), '') is not null and exists (select 1 from public.ad_trial_claims where device_id = p_device and user_id <> p_user and status <> 'released'))
     or (nullif(btrim(coalesce(p_fingerprint, '')), '') is not null and exists (select 1 from public.ad_trial_claims where fingerprint = p_fingerprint and user_id <> p_user and status <> 'released')) then
    v_flags := array['duplicate_device'];
  end if;
  insert into public.ad_trial_claims (user_id, application_id, credit_minor, email_norm, phone, device_id, fingerprint, flags)
  values (p_user, p_application, v_used, public.ad_email_norm(v_email), v_phone, nullif(left(btrim(coalesce(p_device, '')), 64), ''), nullif(left(btrim(coalesce(p_fingerprint, '')), 128), ''), v_flags);
  return jsonb_build_object('ok', true, 'credit_applied', v_used, 'flags', to_jsonb(v_flags));
exception when unique_violation then
  -- lost a race for the same account, email or phone: everything above is undone and they pay the full price
  return jsonb_build_object('ok', true, 'credit_applied', 0, 'reason', 'already_claimed');
end;
$$;

-- A campaign the credit covers in full: no provider, so nothing to verify. Ends at 'paid', and activation then holds it for
-- an admin (trial_review). A campaign with anything left to pay never comes here: it goes through the provider and webhook.
create or replace function public.ad_trial_settle(p_user uuid, p_application uuid, p_quote uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_q     record;
  v_bad   integer;
  v_total bigint;
  v_trial bigint;
  v_ref   text;
  v_ids   uuid[];
begin
  if not exists (select 1 from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id where c.id = p_application and a.user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform 1 from public.ad_campaigns where application_id = p_application order by id for update;
  select * into v_q from public.ad_payment_quotes where id = p_quote and application_id = p_application and user_id = p_user;
  if not found or v_q.status <> 'open' or v_q.total_minor <> 0 then return jsonb_build_object('ok', false, 'reason', 'quote_invalid'); end if;
  if v_q.expires_at <= now() then return jsonb_build_object('ok', false, 'reason', 'quote_expired'); end if;
  select count(*) filter (where status not in ('awaiting_payment', 'payment_processing') or payment_verified_at is not null or rules_accepted_at is null),
         coalesce(sum(total_amount_minor), -1), coalesce(sum(trial_credit_minor), 0)
    into v_bad, v_total, v_trial from public.ad_campaigns where application_id = p_application;
  if v_bad > 0 then return jsonb_build_object('ok', false, 'reason', 'not_payable'); end if;
  if v_total <> 0 or v_trial <= 0 then return jsonb_build_object('ok', false, 'reason', 'not_free'); end if;
  if not exists (select 1 from public.ad_trial_claims where application_id = p_application and user_id = p_user and status = 'reserved') then
    return jsonb_build_object('ok', false, 'reason', 'no_claim');
  end if;
  v_ref := 'trial:' || p_application::text;
  update public.ad_campaigns set status = 'paid', payment_method = 'trial', payment_reference = v_ref, payment_verified_at = now()
   where application_id = p_application;
  update public.ad_payment_quotes set status = 'used', used_at = now() where id = p_quote;
  select array_agg(id) into v_ids from public.ad_campaigns where application_id = p_application;
  insert into public.ad_campaign_events (campaign_id, kind, from_status, to_status, actor_id, actor_role, reason)
  select unnest(v_ids), 'paid', 'awaiting_payment', 'paid', p_user, 'advertiser', 'free trial credit';
  return jsonb_build_object('ok', true, 'campaign_ids', to_jsonb(v_ids));
end;
$$;

-- ── audience ───────────────────────────────────────────────────────────────────────────────────────────────────

-- Once a day at most, from the hourly housekeeping. A failure keeps yesterday's row and says so in the log.
create or replace function public.ad_audience_refresh(p_force boolean default false) returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare
  v_since   timestamptz := now() - interval '30 days';
  v_geo     timestamptz;
  v_active  bigint;
  v_views   bigint;
  v_week    bigint;
  v_loc     bigint;
  v_country jsonb;
  v_city    jsonb;
begin
  if not p_force and exists (select 1 from public.ad_audience_stats where computed_at > now() - interval '23 hours') then
    return jsonb_build_object('ok', true, 'skipped', 'fresh');
  end if;
  select geo_reliable_since into v_geo from public.ad_platform_settings where id;
  select count(distinct visitor_id), count(*) into v_active, v_views
    from public.analytics_events where event_type = 'page_view' and occurred_at >= v_since and not coalesce(is_bot, false);
  -- complete days only: the last seven, today excluded
  select count(*) into v_week from public.analytics_events
   where event_type = 'page_view' and not coalesce(is_bot, false) and occurred_at >= date_trunc('day', now()) - interval '7 days' and occurred_at < date_trunc('day', now());
  select count(*) into v_loc from public.analytics_events
   where event_type = 'page_view' and not coalesce(is_bot, false) and occurred_at >= greatest(v_since, coalesce(v_geo, now())) and country is not null;
  select coalesce(jsonb_agg(jsonb_build_object('code', country, 'views', n) order by n desc), '[]'::jsonb) into v_country
    from (select country, count(*) n from public.analytics_events
           where event_type = 'page_view' and not coalesce(is_bot, false) and occurred_at >= greatest(v_since, coalesce(v_geo, now())) and country is not null
           group by country order by n desc limit 60) t;
  select coalesce(jsonb_agg(jsonb_build_object('country', country, 'region', region, 'city', city, 'views', n) order by n desc), '[]'::jsonb) into v_city
    from (select country, region, city, count(*) n from public.analytics_events
           where event_type = 'page_view' and not coalesce(is_bot, false) and occurred_at >= greatest(v_since, coalesce(v_geo, now())) and country is not null and city is not null
           group by country, region, city order by n desc limit 100) t;
  insert into public.ad_audience_stats (id, computed_at, active_visitors_30d, views_30d, views_daily, location_views, countries, cities)
  values (true, now(), v_active, v_views, v_week / 7, v_loc, v_country, v_city)
  on conflict (id) do update set computed_at = excluded.computed_at, active_visitors_30d = excluded.active_visitors_30d, views_30d = excluded.views_30d,
    views_daily = excluded.views_daily, location_views = excluded.location_views, countries = excluded.countries, cities = excluded.cities;
  return jsonb_build_object('ok', true, 'active', v_active, 'views', v_views);
exception when others then
  raise warning 'ad_audience_refresh failed: %', sqlerrm;
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end;
$$;

-- ── house ads ──────────────────────────────────────────────────────────────────────────────────────────────────

-- From the browser, batched. Only ever counts a house ad: it can touch no campaign, stat or payment.
create or replace function public.track_house_ad_events(p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  r    jsonb;
  v_n  integer := 0;
  v_s  text;
  v_k  text;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 20 then return 0; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_s := r ->> 'slot';
    v_k := r ->> 'kind';
    continue when v_s is null or v_s !~ '^[a-z0-9_]{1,40}$' or v_k not in ('impression', 'click');
    insert into public.ad_house_daily (day, slot_id, impressions, clicks)
    values ((now() at time zone 'utc')::date, v_s, case when v_k = 'impression' then 1 else 0 end, case when v_k = 'click' then 1 else 0 end)
    on conflict (day, slot_id) do update
      set impressions = public.ad_house_daily.impressions + excluded.impressions, clicks = public.ad_house_daily.clicks + excluded.clicks;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ── creator referrals ──────────────────────────────────────────────────────────────────────────────────────────

create or replace function public.ad_referral_code_for(p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_try  integer := 0;
begin
  select code into v_code from public.ad_referral_codes where user_id = p_user;
  if v_code is not null then return v_code; end if;
  loop
    v_try := v_try + 1;
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
    begin
      insert into public.ad_referral_codes (user_id, code) values (p_user, v_code) on conflict (user_id) do nothing;
      select code into v_code from public.ad_referral_codes where user_id = p_user;
      return v_code;
    exception when unique_violation then
      if v_try >= 5 then raise; end if;
    end;
  end loop;
end;
$$;

-- The first referral stands, and only an account that has never paid real money for an ad can be referred.
create or replace function public.ad_referral_attach(p_advertiser uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s          record;
  v_referrer uuid;
  v_code     text := upper(btrim(coalesce(p_code, '')));
begin
  if p_advertiser is null or v_code !~ '^[A-Z0-9]{6,16}$' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select referral_enabled, referral_window_days into s from public.ad_platform_settings where id;
  if not coalesce(s.referral_enabled, false) then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  select user_id into v_referrer from public.ad_referral_codes where code = v_code;
  if v_referrer is null then return jsonb_build_object('ok', false, 'reason', 'unknown_code'); end if;
  if v_referrer = p_advertiser then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if exists (select 1 from public.ad_referrals where advertiser_user_id = p_advertiser) then return jsonb_build_object('ok', false, 'reason', 'already_referred'); end if;
  if exists (select 1 from public.ad_campaigns c join public.advertisers a on a.id = c.advertiser_id where a.user_id = p_advertiser and c.payment_verified_at is not null and coalesce(c.payment_method, '') <> 'trial') then
    return jsonb_build_object('ok', false, 'reason', 'existing_advertiser');
  end if;
  insert into public.ad_referrals (advertiser_user_id, referrer_id, code, window_ends_at)
  values (p_advertiser, v_referrer, v_code, now() + make_interval(days => s.referral_window_days))
  on conflict (advertiser_user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- A commission comes back. Already paid in: taken from the available balance, and any rest becomes debt, as 0318 does.
create or replace function public.ad_referral_reverse(p_reference text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_c    public.ad_referral_commissions%rowtype;
  v_b    public.sub_balances%rowtype;
  v_take bigint;
begin
  select * into v_c from public.ad_referral_commissions where payment_reference = p_reference for update;
  if not found or v_c.status = 'reversed' then return; end if;
  if v_c.status = 'paid' and v_c.commission_minor > 0 then
    insert into public.sub_balances (creator_id) values (v_c.referrer_id) on conflict (creator_id) do nothing;
    select * into v_b from public.sub_balances where creator_id = v_c.referrer_id for update;
    v_take := least(v_b.available_cents, v_c.commission_minor);
    update public.sub_balances
       set available_cents = available_cents - v_take, debt_cents = debt_cents + (v_c.commission_minor - v_take), updated_at = now()
     where creator_id = v_c.referrer_id returning * into v_b;
    insert into public.sub_ledger (creator_id, kind, amount_cents, pending_after, available_after, reference, note)
    values (v_c.referrer_id, 'ad_referral_reversal', -v_c.commission_minor, v_b.pending_cents, v_b.available_cents, 'adref:' || v_c.id::text || ':' || v_c.credit_seq::text || ':r',
            'Advertiser referral commission reversed');
  end if;
  update public.ad_referral_commissions set status = 'reversed', reversed_at = now(), reversal_reason = left(p_reason, 200), updated_at = now() where id = v_c.id;
  insert into public.financial_audit_log (action, target_type, target_id, details)
  values ('ad_referral_commission_reversed', 'ad_referral_commission', v_c.id::text, jsonb_build_object('referrer_id', v_c.referrer_id, 'commission_minor', v_c.commission_minor, 'reason', left(p_reason, 200)));
end;
$$;

-- The verified payment row decides. amount_cents is what was really charged in USD, so the trial credit is already out of it.
-- A failure here must never fail a payment: it is logged, and the money path carries on.
create or replace function public.ad_referral_on_attempt() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s   record;
  v_r public.ad_referrals%rowtype;
begin
  if new.purpose <> 'ad_campaign' or new.status is not distinct from old.status then return new; end if;
  if new.status = 'success' then
    -- a chargeback won: the commission reversed with it stands again, and is held again
    update public.ad_referral_commissions set status = 'pending', reversed_at = null, reversal_reason = null, available_at = now() + make_interval(days => coalesce((select referral_hold_days from public.ad_platform_settings where id), 14)), updated_at = now()
     where payment_reference = new.reference and status = 'reversed';
    if found then return new; end if;
    select referral_enabled, referral_commission_bp, referral_hold_days into s from public.ad_platform_settings where id;
    if not coalesce(s.referral_enabled, false) or coalesce(s.referral_commission_bp, 0) <= 0 or coalesce(new.amount_cents, 0) <= 0 or new.currency <> 'USD' then return new; end if;
    select * into v_r from public.ad_referrals where advertiser_user_id = new.user_id;
    if not found or v_r.window_ends_at < now() then return new; end if;
    insert into public.ad_referral_commissions (referrer_id, advertiser_user_id, payment_reference, base_minor, rate_bp, commission_minor, available_at)
    values (v_r.referrer_id, new.user_id, new.reference, new.amount_cents, s.referral_commission_bp, floor(new.amount_cents::numeric * s.referral_commission_bp / 10000)::bigint, now() + make_interval(days => s.referral_hold_days))
    on conflict (payment_reference) do nothing;
  elsif new.status in ('refunded', 'partially_refunded', 'chargeback') then
    perform public.ad_referral_reverse(new.reference, new.status);
  end if;
  return new;
exception when others then
  raise warning 'ad_referral_on_attempt failed for %: %', new.reference, sqlerrm;
  return new;
end;
$$;

-- Held commissions that are due go into the SUB balance (debt first). A suspended referrer's wait.
create or replace function public.ad_referral_release(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c      public.ad_referral_commissions%rowtype;
  v_b    public.sub_balances%rowtype;
  v_pay  bigint;
  v_seq  integer;
  v_paid integer := 0;
begin
  for c in select * from public.ad_referral_commissions where status = 'pending' and available_at <= now() order by available_at, id limit greatest(1, least(coalesce(p_limit, 100), 500)) for update skip locked loop
    continue when exists (select 1 from public.profiles where id = c.referrer_id and coalesce(is_suspended, false));
    v_seq := c.credit_seq + 1;
    if c.commission_minor > 0 then
      insert into public.sub_balances (creator_id) values (c.referrer_id) on conflict (creator_id) do nothing;
      select * into v_b from public.sub_balances where creator_id = c.referrer_id for update;
      v_pay := least(v_b.debt_cents, c.commission_minor);
      update public.sub_balances
         set available_cents = available_cents + c.commission_minor - v_pay, debt_cents = debt_cents - v_pay, updated_at = now()
       where creator_id = c.referrer_id returning * into v_b;
      insert into public.sub_ledger (creator_id, kind, amount_cents, pending_after, available_after, reference, note)
      values (c.referrer_id, 'ad_referral_commission', c.commission_minor, v_b.pending_cents, v_b.available_cents, 'adref:' || c.id::text || ':' || v_seq::text,
              case when v_pay > 0 then 'Advertiser referral commission, after settling a refund' else 'Advertiser referral commission' end);
    end if;
    update public.ad_referral_commissions set status = 'paid', paid_at = now(), credit_seq = v_seq, updated_at = now() where id = c.id;
    v_paid := v_paid + 1;
  end loop;
  return jsonb_build_object('ok', true, 'paid', v_paid);
end;
$$;

create or replace function public.ad_referral_summary(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'referred', (select count(*) from public.ad_referrals where referrer_id = p_user),
    'spend_minor', coalesce((select sum(base_minor) from public.ad_referral_commissions where referrer_id = p_user and status <> 'reversed'), 0),
    'pending_minor', coalesce((select sum(commission_minor) from public.ad_referral_commissions where referrer_id = p_user and status = 'pending'), 0),
    'paid_minor', coalesce((select sum(commission_minor) from public.ad_referral_commissions where referrer_id = p_user and status = 'paid'), 0)
  );
$$;

-- What happens to a campaign's credit, and its commission, as it moves. A failure never blocks the campaign.
create or replace function public.ad_campaign_growth_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.trial_credit_minor, 0) > 0 then
    if old.payment_verified_at is null and new.payment_verified_at is not null then
      update public.ad_trial_claims set status = 'used', used_at = now() where application_id = coalesce(new.application_id, new.id) and status = 'reserved';
    end if;
    -- refused before it ever ran: they fix the ad and still have their free start
    if new.status = 'rejected' and old.status <> 'rejected' and new.started_at is null then
      update public.ad_trial_claims set status = 'released', released_at = now() where application_id = coalesce(new.application_id, new.id) and status <> 'released';
    end if;
  end if;
  if new.refund_status = 'refunded' and old.refund_status is distinct from 'refunded' and new.payment_reference is not null then
    perform public.ad_referral_reverse(new.payment_reference, 'refunded');
  end if;
  return new;
exception when others then
  raise warning 'ad_campaign_growth_sync failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;

-- ── the end-of-campaign summary ────────────────────────────────────────────────────────────────────────────────

-- Claimed before it is sent, so never twice. Each row carries the real totals.
create or replace function public.ad_campaign_end_notices(p_limit integer default 50) returns table (campaign_id uuid, impressions bigint, clicks bigint, spend_minor bigint, stats_multiplier numeric)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select c.id from public.ad_campaigns c
     where c.status in ('expired', 'completed') and c.end_summary_sent_at is null and c.payment_verified_at is not null
     order by c.end_at limit greatest(1, least(coalesce(p_limit, 50), 200)) for update skip locked
  ), claimed as (
    update public.ad_campaigns c set end_summary_sent_at = now() from due where c.id = due.id
    returning c.id, c.total_amount_minor, c.stats_multiplier
  )
  select cl.id, coalesce(sum(st.impressions), 0)::bigint, coalesce(sum(st.clicks), 0)::bigint, coalesce(cl.total_amount_minor, 0)::bigint, coalesce(cl.stats_multiplier, 1)::numeric
    from claimed cl left join public.ad_campaign_daily_stats st on st.campaign_id = cl.id
   group by cl.id, cl.total_amount_minor, cl.stats_multiplier;
end;
$$;

-- ── triggers and grants ────────────────────────────────────────────────────────────────────────────────────────

do $$
begin
  execute 'drop trigger if exists ad_referral_on_attempt on public.ai_topup_attempts';
  execute 'create trigger ad_referral_on_attempt after update of status on public.ai_topup_attempts for each row execute function public.ad_referral_on_attempt()';
  execute 'drop trigger if exists ad_campaign_growth_sync on public.ad_campaigns';
  execute 'create trigger ad_campaign_growth_sync after update on public.ad_campaigns for each row execute function public.ad_campaign_growth_sync()';
  execute 'revoke all on function public.ad_email_norm(text) from public, anon, authenticated';
  execute 'revoke all on function public.ad_trial_status(uuid, uuid) from public, anon, authenticated';
  execute 'revoke all on function public.ad_trial_apply(uuid, uuid, text, text) from public, anon, authenticated';
  execute 'revoke all on function public.ad_trial_settle(uuid, uuid, uuid) from public, anon, authenticated';
  execute 'revoke all on function public.ad_audience_refresh(boolean) from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_code_for(uuid) from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_attach(uuid, text) from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_reverse(text, text) from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_on_attempt() from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_release(integer) from public, anon, authenticated';
  execute 'revoke all on function public.ad_referral_summary(uuid) from public, anon, authenticated';
  execute 'revoke all on function public.ad_campaign_growth_sync() from public, anon, authenticated';
  execute 'revoke all on function public.ad_campaign_end_notices(integer) from public, anon, authenticated';
  execute 'revoke all on function public.track_house_ad_events(jsonb) from public';
  execute 'grant execute on function public.track_house_ad_events(jsonb) to anon, authenticated, service_role';
  execute 'grant execute on function public.ad_trial_status(uuid, uuid) to service_role';
  execute 'grant execute on function public.ad_trial_apply(uuid, uuid, text, text) to service_role';
  execute 'grant execute on function public.ad_trial_settle(uuid, uuid, uuid) to service_role';
  execute 'grant execute on function public.ad_audience_refresh(boolean) to service_role';
  execute 'grant execute on function public.ad_referral_code_for(uuid) to service_role';
  execute 'grant execute on function public.ad_referral_attach(uuid, text) to service_role';
  execute 'grant execute on function public.ad_referral_release(integer) to service_role';
  execute 'grant execute on function public.ad_referral_summary(uuid) to service_role';
  execute 'grant execute on function public.ad_campaign_end_notices(integer) to service_role';
end;
$$;
