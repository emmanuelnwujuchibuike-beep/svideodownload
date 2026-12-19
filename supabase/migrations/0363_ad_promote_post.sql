-- ═══════════════════════════════════════════════════════════════════════════
--  0363 — Promote a post: an ad made from a post, shown Everywhere (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-12-19: "I want ad can be created directly from a post and it publish everywhere, just like Tiktok and
-- Snapchat, without uploading separate video. They can create ad from uploaded and select duration, format, type (by
-- view and duration), region and payment." Owner decisions the same day: one admin-set "Everywhere" price; a video
-- longer than a placement allows plays its first part (the post opens for the rest); the iPhone app too, from the wallet.
--
-- Extends the ad platform (0195 onward) and rebuilds nothing:
--   · An Everywhere application is the existing application (one campaign per placement, application_id), with a
--     campaign in every placement whose format can show the post. Slots, activation, serving, counting and payment are
--     unchanged: each campaign is still one placement.
--   · Its price is ONE admin price — ad_everywhere_prices (per period, per currency) or, by views, one rate per 1,000 —
--     split across its campaigns in whole minor units (the first campaign by id takes the remainder), so the lines add
--     up to exactly the Everywhere price and the existing quote, begin and settle checks hold.
--   · By views, the target is split the same way, so each campaign's own delivery counter (0240) keeps working.
--   · The creative is the post's own media (ad_creatives.post_id). play_seconds caps how much of a long video plays.
--   · everywhere_enabled is OFF by default: selling it is the owner's switch (as views_enabled was).
--
-- Safe to run twice. No semicolon inside any quoted string. Plain statements first, then every dollar-quoted block.

alter table public.ad_platform_settings add column if not exists everywhere_enabled boolean not null default false;
alter table public.ad_platform_settings add column if not exists everywhere_views_rate_per_1000_minor integer;
alter table public.ad_platform_settings drop constraint if exists ad_platform_settings_everywhere_chk;
alter table public.ad_platform_settings add constraint ad_platform_settings_everywhere_chk check (
  everywhere_views_rate_per_1000_minor is null or everywhere_views_rate_per_1000_minor between 1 and 1000000);

alter table public.ad_campaigns add column if not exists promoted_post_id uuid;
alter table public.ad_campaigns add column if not exists bundle text;
alter table public.ad_campaigns add column if not exists bundle_target_views integer;
alter table public.ad_campaigns drop constraint if exists ad_campaigns_bundle_chk;
alter table public.ad_campaigns add constraint ad_campaigns_bundle_chk check (
  (bundle is null or bundle = 'everywhere')
  and (bundle_target_views is null or bundle_target_views > 0)
  and (bundle is null or application_id is not null));
create index if not exists ad_campaigns_bundle_idx on public.ad_campaigns (application_id) where bundle is not null;
create index if not exists ad_campaigns_promoted_post_idx on public.ad_campaigns (promoted_post_id) where promoted_post_id is not null;

alter table public.ad_creatives add column if not exists post_id uuid;
alter table public.ad_creatives add column if not exists play_seconds integer;
alter table public.ad_creatives drop constraint if exists ad_creatives_play_chk;
alter table public.ad_creatives add constraint ad_creatives_play_chk check (play_seconds is null or play_seconds between 1 and 600);

create table if not exists public.ad_everywhere_prices (
  duration_id uuid not null references public.ad_durations (id) on delete cascade,
  currency    text not null,
  price_minor bigint not null check (price_minor > 0),
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now(),
  primary key (duration_id, currency)
);
alter table public.ad_everywhere_prices enable row level security;
revoke all on public.ad_everywhere_prices from public, anon, authenticated;
grant select on public.ad_everywhere_prices to anon, authenticated;
drop policy if exists ad_everywhere_prices_read on public.ad_everywhere_prices;
create policy ad_everywhere_prices_read on public.ad_everywhere_prices for select to anon, authenticated using (enabled);

comment on table public.ad_everywhere_prices is 'The Everywhere price per campaign period (0363): one price for a promoted post shown in every placement that fits it. Split across the application''s campaigns at quote time. Admin-edited, service role writes.';
comment on column public.ad_creatives.play_seconds is 'How much of a promoted post''s video plays as this ad (0363): the format''s video limit at most. Null = the whole creative.';

-- The Everywhere price of ONE campaign of an Everywhere application: its share of the one price.
create or replace function public.ad_everywhere_quote(p_campaign uuid, p_currency text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s          public.ad_platform_settings%rowtype;
  sj         jsonb;
  c          record;
  v_n        integer;
  v_rank     integer;
  v_days     integer;
  v_d_on     boolean;
  v_d_views  boolean;
  v_list     bigint;
  v_total    bigint;
  v_pct      integer := 0;
  v_share    bigint;
  v_share_l  bigint;
  v_target   integer;
  v_min      bigint;
begin
  select * into s from public.ad_platform_settings where id;
  sj := to_jsonb(s);
  select id, application_id, duration_id, pricing_model, target_views, bundle_target_views into c
    from public.ad_campaigns where id = p_campaign;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not coalesce(s.everywhere_enabled, false) then return jsonb_build_object('ok', false, 'reason', 'everywhere_disabled'); end if;

  -- the application's live Everywhere campaigns, and this one's place among them (by id, stable)
  select count(*), count(*) filter (where x.id < c.id) into v_n, v_rank
    from public.ad_campaigns x
   where x.application_id = c.application_id and x.bundle = 'everywhere'
     and x.status not in ('cancelled', 'removed', 'rejected');
  if coalesce(v_n, 0) = 0 then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  select duration_days, enabled, coalesce(views_enabled, true) into v_days, v_d_on, v_d_views from public.ad_durations where id = c.duration_id;
  if not coalesce(v_d_on, false) then return jsonb_build_object('ok', false, 'reason', 'duration_disabled'); end if;

  if c.pricing_model = 'views_based' then
    if not coalesce(s.views_enabled, false) then return jsonb_build_object('ok', false, 'reason', 'views_pricing_disabled'); end if;
    if s.everywhere_views_rate_per_1000_minor is null then return jsonb_build_object('ok', false, 'reason', 'views_not_offered'); end if;
    if p_currency is distinct from 'USD' then return jsonb_build_object('ok', false, 'reason', 'currency_unsupported'); end if;
    if not v_d_views then return jsonb_build_object('ok', false, 'reason', 'duration_disabled'); end if;
    v_target := c.bundle_target_views;
    if v_target is null or v_target < s.views_min_target then return jsonb_build_object('ok', false, 'reason', 'target_too_small', 'min', s.views_min_target); end if;
    if v_target > s.views_max_target then return jsonb_build_object('ok', false, 'reason', 'target_too_large', 'max', s.views_max_target); end if;
    if v_target % s.views_target_step <> 0 then return jsonb_build_object('ok', false, 'reason', 'target_step', 'step', s.views_target_step); end if;
    -- each campaign delivers its share of the target: the split the server wrote must be the split here
    if c.target_views is distinct from (v_target / v_n + case when v_rank = 0 then v_target % v_n else 0 end) then
      return jsonb_build_object('ok', false, 'reason', 'target_split');
    end if;
    v_list := (v_target::bigint * s.everywhere_views_rate_per_1000_minor) / 1000;
    if to_regprocedure('public.ad_views_discount_percent(integer)') is not null then
      execute 'select public.ad_views_discount_percent($1)' into v_pct using v_target;
    end if;
    v_pct := coalesce(v_pct, 0);
    v_total := v_list - (v_list * v_pct) / 100;
    v_min := coalesce((sj ->> 'views_min_checkout_minor')::bigint, 0);
    if v_total <= 0 then return jsonb_build_object('ok', false, 'reason', 'no_price'); end if;
    if v_total < v_min then return jsonb_build_object('ok', false, 'reason', 'below_min_checkout', 'min_minor', v_min); end if;
  else
    if not coalesce((sj ->> 'fixed_enabled')::boolean, true) then return jsonb_build_object('ok', false, 'reason', 'fixed_pricing_disabled'); end if;
    select price_minor into v_list from public.ad_everywhere_prices
     where duration_id = c.duration_id and currency = p_currency and enabled;
    if v_list is null then return jsonb_build_object('ok', false, 'reason', 'no_price'); end if;
    v_total := v_list;
  end if;

  -- whole minor units: every campaign gets total / n, the first also the remainder — the lines add up to the total
  v_share := v_total / v_n + case when v_rank = 0 then v_total % v_n else 0 end;
  v_share_l := v_list / v_n + case when v_rank = 0 then v_list % v_n else 0 end;

  return jsonb_strip_nulls(jsonb_build_object(
    'ok', true, 'currency', p_currency, 'bundle', 'everywhere', 'bundle_size', v_n,
    'bundle_total', v_total, 'bundle_list_price', v_list,
    'list_price', v_share_l, 'discount_percent', v_pct, 'total', v_share,
    'duration_days', v_days, 'extra_days', 0, 'pricing_plan_id', null, 'promotion_id', null, 'quoted_at', now(),
    'pricing_model', case when c.pricing_model = 'views_based' then 'views_based' end,
    'target_views', case when c.pricing_model = 'views_based' then c.target_views end,
    'bundle_target_views', case when c.pricing_model = 'views_based' then v_target end,
    'rate_per_1000_minor', case when c.pricing_model = 'views_based' then s.everywhere_views_rate_per_1000_minor end,
    'terms', case when c.pricing_model = 'views_based' then jsonb_strip_nulls(jsonb_build_object(
                'auto_extend', s.views_auto_extend, 'extension_days', s.views_extension_days,
                'max_extensions', s.views_max_extensions, 'extension_fee_minor', 0,
                'extend_when_advertiser_paused', sj -> 'views_extend_when_advertiser_paused',
                'suspension_policy', sj -> 'views_suspension_policy', 'on_exhausted', sj -> 'views_on_exhausted')) end));
end;
$$;

-- 0242's quote, with the Everywhere branch first. Everything else is unchanged.
create or replace function public.ad_campaign_quote(p_campaign uuid, p_currency text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_placement uuid;
  v_duration  uuid;
  v_model     text;
  v_target    integer;
  v_bundle    text;
begin
  select c.placement_id, c.duration_id, c.pricing_model, c.target_views, c.bundle into v_placement, v_duration, v_model, v_target, v_bundle
    from public.ad_campaigns c where c.id = p_campaign;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- 0363: a promoted post shown Everywhere is priced as one, shared across its campaigns
  if v_bundle = 'everywhere' then return public.ad_everywhere_quote(p_campaign, p_currency); end if;
  if v_model = 'views_based' then return public.ad_views_price_for(v_placement, v_duration, v_target, p_currency); end if;
  -- new sales only: an extension of a running campaign goes through ad_extension_quote, untouched
  if not coalesce((select fixed_enabled from public.ad_platform_settings where id), true) then
    return jsonb_build_object('ok', false, 'reason', 'fixed_pricing_disabled');
  end if;
  return public.ad_price_for(v_placement, v_duration, p_currency);
end;
$$;

-- The Everywhere menu for the Promote screens: on/off, the periods with a price, the views rate. Public, like ad_catalog.
create or replace function public.ad_everywhere_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((select everywhere_enabled from public.ad_platform_settings where id), false),
    'currency', (select display_currency from public.ad_platform_settings where id),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('duration_id', d.id, 'name', d.name, 'days', d.duration_days, 'currency', e.currency, 'price_minor', e.price_minor) order by d.duration_days)
                          from public.ad_everywhere_prices e join public.ad_durations d on d.id = e.duration_id
                         where e.enabled and d.enabled), '[]'::jsonb),
    'views', (select case when s.views_enabled and s.everywhere_views_rate_per_1000_minor is not null then jsonb_build_object(
                'rate_per_1000_minor', s.everywhere_views_rate_per_1000_minor, 'min', s.views_min_target, 'max', s.views_max_target, 'step', s.views_target_step,
                'periods', coalesce((select jsonb_agg(jsonb_build_object('duration_id', d.id, 'name', d.name, 'days', d.duration_days) order by d.duration_days)
                                      from public.ad_durations d where d.enabled and coalesce(d.views_enabled, true)), '[]'::jsonb)) end
                from public.ad_platform_settings s where s.id));
$$;

-- 0334's serving snapshot, with what a promoted post's ad needs: the post, and how much of its video plays.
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
        'advertiser_name', coalesce(nullif(left(btrim(c.brand_name), 60), ''), a.display_name),
        'start_at', c.start_at, 'end_at', c.end_at, 'target_pages', c.target_pages,
        'target_locations', c.target_locations,
        -- 0363: the post this ad promotes (its page opens for the rest of a long video)
        'promoted_post_id', c.promoted_post_id,
        'slot_number', (select min(sl.slot_number) from public.ad_slots sl
                         where sl.campaign_id = c.id and sl.placement_id = c.placement_id and sl.status = 'assigned'),
        'creatives', coalesce((select jsonb_agg(jsonb_build_object(
            'id', cr.id, 'format_code', cr.format_code, 'media_type', cr.media_type,
            'media_url', cr.media_url, 'thumbnail_url', cr.thumbnail_url,
            'destination_url', cr.destination_url, 'headline', cr.headline, 'description', cr.description,
            'duration_seconds', cr.duration_seconds, 'width', cr.width, 'height', cr.height,
            'file_size_bytes', cr.file_size_bytes, 'status', cr.status,
            'validation_status', cr.validation_status, 'url_validation_status', cr.url_validation_status,
            'slides', (select jsonb_agg(sl.value -> 'url' order by sl.ordinality)
                         from jsonb_array_elements(coalesce(cr.slides, '[]'::jsonb)) with ordinality as sl(value, ordinality)
                        where sl.value ? 'url'),
            'audio_url', cr.audio_url,
            -- 0363: a promoted post's creative, and the most of its video that plays here
            'post_id', cr.post_id, 'play_seconds', cr.play_seconds)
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

revoke all on function public.ad_everywhere_quote(uuid, text) from public, anon, authenticated;
grant execute on function public.ad_everywhere_quote(uuid, text) to service_role;
grant execute on function public.ad_everywhere_catalog() to anon, authenticated, service_role;
