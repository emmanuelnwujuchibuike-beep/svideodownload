-- 0338 - every ad in a moment counts on its own (owner, 2026-12-03: "ad engagement should be counted separately on each
-- reward ad - 2/2 should not count as 1 view, 1 ad should count, the other should count too, same for the ads in Studio").
--
-- Each ad of the Download-complete pair, and each Apps Studio card, already sends its own view (a new view per creative).
-- But an All-slots campaign that played in a full-screen or reward moment had its interstitial_view and reward video
-- events refused as type_not_for_format, because its campaign format is ALL_SLOTS - so a pair made of an All-slots ad
-- and another ad recorded one view, not two. track_ad_events (last re-created in 0240) is re-created with that one rule
-- widened. Nothing else in the function changes.
-- No semicolon appears inside any quoted string outside the function body. The function is LAST.

create or replace function public.track_ad_events(p_rows jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid     uuid := auth.uid();
  v_rules   jsonb := public.ad_traffic_rules();
  v_headers jsonb;
  v_ip      text;
  v_ua      text;
  v_iph     text;
  v_bot     boolean;
  v_admin   boolean := false;
  v_minute  timestamptz := date_trunc('minute', now());
  v_day     date := (now() at time zone 'utc')::date;
  v_n       integer;
  v_count   integer := 0;
  v_len     integer;
  v_vid     text;
  r         jsonb;
  v_type    text;
  v_cid     uuid;
  v_crid    uuid;
  v_ts      timestamptz;
  c         record;
  v_ok_type boolean;
  v_reasons text[];
  v_prior   integer;
  v_start   timestamptz;
  v_q       boolean;
  v_touched uuid[] := '{}'::uuid[];
  t         record;
  v_uuid    text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_window  interval;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return 0; end if;
  v_len := jsonb_array_length(p_rows);
  if v_len = 0 or v_len > 50 then return 0; end if;

  -- who is sending: network (hashed per day), user agent, signed-in member
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  v_ip := nullif(btrim(coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1))), '');
  v_ua := v_headers ->> 'user-agent';
  if v_ip is not null then
    select left(encode(sha256(convert_to(hash_secret || ':' || v_day::text || ':' || v_ip, 'UTF8')), 'hex'), 32) into v_iph from public.ad_private_settings where id;
  end if;
  -- a request through PostgREST always carries a user agent - none, or an automation one, is a bot signature
  v_bot := v_headers is not null and (v_ua is null or v_ua ~* '(bot|crawl|spider|slurp|headless|phantom|puppeteer|playwright|selenium|python-requests|python-urllib|curl/|wget|httpclient|go-http|okhttp|axios|node-fetch|java/|libwww|scrapy)');
  if v_uid is not null then
    v_admin := coalesce(public.is_admin(), false);
  end if;
  v_vid := left(nullif(p_rows -> 0 ->> 'v', ''), 64);

  -- ingest rate: a network or a visitor over the limit has the whole batch refused (never banned)
  if v_iph is not null then
    insert into public.ad_ingest_counters as k (key, minute, n) values ('ip:' || v_iph, v_minute, v_len)
    on conflict (key, minute) do update set n = k.n + excluded.n returning n into v_n;
    if v_n > (v_rules ->> 'max_events_per_minute_per_ip')::int then return 0; end if;
  end if;
  if v_vid is not null then
    insert into public.ad_ingest_counters as k (key, minute, n) values ('v:' || v_vid, v_minute, v_len)
    on conflict (key, minute) do update set n = k.n + excluded.n returning n into v_n;
    if v_n > (v_rules ->> 'max_events_per_minute_per_visitor')::int then return 0; end if;
  end if;

  v_window := make_interval(mins => (v_rules ->> 'click_view_window_minutes')::int);

  for r in select * from jsonb_array_elements(p_rows)
  loop
    begin
      continue when coalesce(r ->> 'id', '') !~ v_uuid or coalesce(r ->> 'c', '') !~ v_uuid or coalesce(r ->> 'cr', '') !~ v_uuid;
      v_type := r ->> 't';
      continue when v_type is null or v_type not in ('loaded', 'visible', 'impression', 'click', 'video_start', 'video_complete',
                                                    'interstitial_view', 'reward_video_start', 'reward_video_complete',
                                                    'conversion', 'outbound', 'load_failed');
      v_cid := (r ->> 'c')::uuid;
      v_crid := (r ->> 'cr')::uuid;
      v_vid := left(nullif(r ->> 'v', ''), 64);

      -- the client's own clock: optional (older pages), but never stale or from the future
      v_ts := null;
      if (r ->> 'ts') ~ '^[0-9]{10,14}$' then
        v_ts := to_timestamp((r ->> 'ts')::bigint / 1000.0);
        if v_ts < now() - interval '24 hours' or v_ts > now() + interval '10 minutes' then
          insert into public.ad_invalid_daily as d (campaign_id, day, reason, events)
          select v_cid, v_day, 'stale_event', 1 where exists (select 1 from public.ad_campaigns where id = v_cid)
          on conflict (campaign_id, day, reason) do update set events = d.events + 1;
          continue;
        end if;
      end if;

      -- ELIGIBLE at the event time: its own creative, paid, live (15 minutes of grace for a batch in flight)
      select ca.id, ca.status, ca.start_at, ca.end_at, ca.updated_at, ca.payment_verified_at, ad.status as adv_status, ad.user_id as owner_id,
             p.code as placement_code, p.format_code, cr.status as cr_status, cr.updated_at as cr_updated, cr.duration_seconds, ca.pricing_model
        into c
        from public.ad_creatives cr
        join public.ad_campaigns ca on ca.id = cr.campaign_id
        join public.advertisers ad on ad.id = ca.advertiser_id
        join public.ad_placements p on p.id = ca.placement_id
       where cr.id = v_crid and ca.id = v_cid;
      if c.id is null then continue; end if;
      if c.payment_verified_at is null
         or not (c.status = 'active' or (c.status in ('paused', 'expired', 'completed') and c.updated_at > now() - interval '15 minutes'))
         or (c.adv_status <> 'active' and c.updated_at < now() - interval '15 minutes')
         or not (c.cr_status = 'active' or (c.cr_status = 'removed' and c.cr_updated > now() - interval '15 minutes'))
         or c.start_at is null or c.start_at > now() + interval '1 minute'
         or c.end_at is null or c.end_at < now() - interval '15 minutes' then
        insert into public.ad_invalid_daily as d (campaign_id, day, reason, events) values (v_cid, v_day, 'ineligible', 1)
        on conflict (campaign_id, day, reason) do update set events = d.events + 1;
        continue;
      end if;

      -- the event must fit the format
      v_ok_type := case
        -- 0338: an All-slots campaign plays in the full-screen and reward moments too (0211) - its views count there
        when v_type in ('interstitial_view') then c.format_code in ('INTERSTITIAL', 'DOWNLOAD_COMPLETED_INTERSTITIAL', 'ALL_SLOTS')
        when v_type in ('reward_video_start', 'reward_video_complete') then c.format_code in ('REWARD_VIDEO', 'ALL_SLOTS')
        else true end;
      if not v_ok_type then
        insert into public.ad_invalid_daily as d (campaign_id, day, reason, events) values (v_cid, v_day, 'type_not_for_format', 1)
        on conflict (campaign_id, day, reason) do update set events = d.events + 1;
        continue;
      end if;

      -- risk signals - any one makes the event non-qualifying (kept as evidence)
      v_reasons := '{}'::text[];
      if v_bot then v_reasons := v_reasons || 'bot_signature'::text; end if;
      if v_admin then v_reasons := v_reasons || 'internal_traffic'::text; end if;
      if v_uid is not null and v_uid = c.owner_id then v_reasons := v_reasons || 'self_traffic'::text; end if;

      if v_type = 'impression' then
        if v_vid is not null then
          select count(*) into v_prior from public.ad_events
           where campaign_id = v_cid and visitor_id = v_vid and event_type = 'impression' and qualifying and created_at > now() - interval '1 hour';
          if v_prior >= (v_rules ->> 'impressions_per_visitor_hour')::int then v_reasons := v_reasons || 'frequency_visitor'::text; end if;
        end if;
        if v_iph is not null then
          select count(*) into v_prior from public.ad_events
           where campaign_id = v_cid and ip_hash = v_iph and event_type = 'impression' and qualifying and created_at > now() - interval '1 hour';
          if v_prior >= (v_rules ->> 'impressions_per_ip_hour')::int then v_reasons := v_reasons || 'frequency_network'::text; end if;
        end if;
      elsif v_type in ('click', 'conversion', 'outbound') then
        -- a click needs a view of the same creative by the same visitor shortly before it
        if v_vid is null or not exists (
             select 1 from public.ad_events
              where creative_id = v_crid and visitor_id = v_vid and created_at > now() - v_window
                and event_type = case v_type when 'click' then 'visible' when 'conversion' then 'click' else 'conversion' end)
           and not (v_type = 'click' and exists (
             select 1 from public.ad_events
              where creative_id = v_crid and visitor_id = v_vid and created_at > now() - v_window
                and event_type in ('impression', 'interstitial_view', 'reward_video_start'))) then
          v_reasons := v_reasons || case v_type when 'click' then 'click_without_view' else v_type || '_without_click' end;
        end if;
        if v_type = 'click' then
          if v_vid is not null then
            select count(*) into v_prior from public.ad_events
             where campaign_id = v_cid and visitor_id = v_vid and event_type = 'click' and qualifying and created_at > now() - interval '24 hours';
            if v_prior >= (v_rules ->> 'clicks_per_visitor_day')::int then v_reasons := v_reasons || 'repeat_click'::text; end if;
          end if;
          if v_iph is not null then
            select count(*) into v_prior from public.ad_events
             where campaign_id = v_cid and ip_hash = v_iph and event_type = 'click' and qualifying and created_at > now() - interval '24 hours';
            if v_prior >= (v_rules ->> 'clicks_per_ip_day')::int then v_reasons := v_reasons || 'network_click_volume'::text; end if;
          end if;
        end if;
      elsif v_type in ('video_complete', 'reward_video_complete') then
        -- a completion needs its start, and enough time between them for the video's length
        v_start := null;
        if v_vid is not null then
          select max(coalesce(client_ts, created_at)) into v_start from public.ad_events
           where creative_id = v_crid and visitor_id = v_vid and created_at > now() - interval '1 hour'
             and event_type = case v_type when 'video_complete' then 'video_start' else 'reward_video_start' end;
        end if;
        if v_start is null then
          v_reasons := v_reasons || 'completion_without_start'::text;
        elsif v_ts is not null and c.duration_seconds is not null
              and extract(epoch from (v_ts - v_start)) < (v_rules ->> 'min_completion_ratio')::numeric * c.duration_seconds then
          v_reasons := v_reasons || 'completion_too_fast'::text;
        end if;
      end if;

      v_q := cardinality(v_reasons) = 0;
      insert into public.ad_events (event_id, campaign_id, creative_id, placement_code, event_type, page, visitor_id, user_id, ip_hash, qualifying, risk_reasons, client_ts)
      values ((r ->> 'id')::uuid, v_cid, v_crid, c.placement_code, v_type, left(r ->> 'p', 32), v_vid, v_uid, v_iph, v_q, v_reasons, v_ts)
      on conflict (event_id) do nothing;
      get diagnostics v_n = row_count;
      continue when v_n = 0;

      insert into public.ad_campaign_daily_stats as s (campaign_id, creative_id, placement_code, day,
        loads, visibles, impressions, clicks, video_starts, video_completes, interstitial_views, reward_starts, reward_completes,
        conversions, outbounds, invalid_impressions, invalid_clicks, invalid_other, load_failures)
      values (v_cid, v_crid, c.placement_code, v_day,
        (v_q and v_type = 'loaded')::int, (v_q and v_type = 'visible')::int, (v_q and v_type = 'impression')::int, (v_q and v_type = 'click')::int,
        (v_q and v_type = 'video_start')::int, (v_q and v_type = 'video_complete')::int, (v_q and v_type = 'interstitial_view')::int,
        (v_q and v_type = 'reward_video_start')::int, (v_q and v_type = 'reward_video_complete')::int,
        (v_q and v_type = 'conversion')::int, (v_q and v_type = 'outbound')::int,
        (not v_q and v_type = 'impression')::int, (not v_q and v_type = 'click')::int,
        (not v_q and v_type not in ('impression', 'click', 'load_failed'))::int, (v_type = 'load_failed')::int)
      on conflict (campaign_id, creative_id, placement_code, day) do update set
        loads = s.loads + excluded.loads, visibles = s.visibles + excluded.visibles,
        impressions = s.impressions + excluded.impressions, clicks = s.clicks + excluded.clicks,
        video_starts = s.video_starts + excluded.video_starts, video_completes = s.video_completes + excluded.video_completes,
        interstitial_views = s.interstitial_views + excluded.interstitial_views,
        reward_starts = s.reward_starts + excluded.reward_starts, reward_completes = s.reward_completes + excluded.reward_completes,
        conversions = s.conversions + excluded.conversions, outbounds = s.outbounds + excluded.outbounds,
        invalid_impressions = s.invalid_impressions + excluded.invalid_impressions, invalid_clicks = s.invalid_clicks + excluded.invalid_clicks,
        invalid_other = s.invalid_other + excluded.invalid_other, load_failures = s.load_failures + excluded.load_failures;

      -- 0240: a qualifying view counts toward a guaranteed-views target once (the event id above), under
      -- the delivery row lock, never past the target. A late one after fulfilment stays in the stats only.
      if v_q and v_type = 'impression' and c.pricing_model = 'views_based' then
        perform public.ad_views_credit(v_cid);
      end if;

      if not v_q then
        insert into public.ad_invalid_daily as d (campaign_id, day, reason, events) values (v_cid, v_day, v_reasons[1], 1)
        on conflict (campaign_id, day, reason) do update set events = d.events + 1;
      end if;
      if not (v_cid = any (v_touched)) then v_touched := v_touched || v_cid; end if;
      v_count := v_count + 1;
    exception when others then
      raise warning 'track_ad_events row skipped: % %', sqlstate, sqlerrm;
    end;
  end loop;

  -- escalation: cheap reads of today's counters for the campaigns this batch touched
  begin
    for t in
      select st.campaign_id,
             sum(st.impressions + st.clicks + st.visibles + st.loads + st.video_starts + st.video_completes + st.interstitial_views
                 + st.reward_starts + st.reward_completes + st.conversions + st.outbounds) as valid_n,
             sum(st.invalid_impressions + st.invalid_clicks + st.invalid_other) as invalid_n,
             sum(st.invalid_clicks) as invalid_clicks, sum(st.load_failures) as failures, sum(st.loads) as loads
        from public.ad_campaign_daily_stats st
       where st.campaign_id = any (v_touched) and st.day = v_day
       group by st.campaign_id
    loop
      if t.valid_n + t.invalid_n >= (v_rules ->> 'flag_min_events')::int
         and t.invalid_n::numeric / greatest(1, t.valid_n + t.invalid_n) > (v_rules ->> 'flag_invalid_ratio')::numeric then
        perform public.ad_raise_risk_flag(t.campaign_id, null, 'invalid_traffic', 'medium',
          jsonb_build_object('valid', t.valid_n, 'invalid', t.invalid_n, 'day', v_day));
      end if;
      if t.invalid_clicks >= (v_rules ->> 'flag_invalid_clicks')::int then
        perform public.ad_raise_risk_flag(t.campaign_id, null, 'click_anomaly', 'medium',
          jsonb_build_object('invalid_clicks', t.invalid_clicks, 'day', v_day));
      end if;
      if t.failures >= (v_rules ->> 'flag_load_failures')::int and t.failures > t.loads then
        perform public.ad_raise_risk_flag(t.campaign_id, null, 'creative_load_failures', 'low',
          jsonb_build_object('failures', t.failures, 'loads', t.loads, 'day', v_day));
      end if;
    end loop;
    if v_uid is not null and exists (
      select 1 from public.ad_invalid_daily d join public.ad_campaigns ca on ca.id = d.campaign_id join public.advertisers ad on ad.id = ca.advertiser_id
       where d.campaign_id = any (v_touched) and d.day = v_day and d.reason = 'self_traffic' and ad.user_id = v_uid
         and d.events >= (v_rules ->> 'flag_self_traffic')::int) then
      perform public.ad_raise_risk_flag(null, (select id from public.advertisers where user_id = v_uid), 'self_traffic', 'low', jsonb_build_object('day', v_day));
    end if;
  exception when others then
    raise warning 'track_ad_events escalation skipped: % %', sqlstate, sqlerrm;
  end;
  return v_count;
end;
$$;
