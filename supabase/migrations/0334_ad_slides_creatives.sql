-- 0334 - SLIDES: a reward ad made of 2 to 5 images, with the own audio of the advertiser (owner, 2026-12-02: "users able to upload
-- images slide up to 5 image ... this only works for reward video so users can use slides as video ... user who upload slide can
-- add external audio to the slide").
--
--   ad_creatives.media_type slides    - the creative is a slideshow. media_url is its FIRST slide (the cover every list shows).
--   ad_creatives.slides               - every slide in order. While staged: [{path, mime}]. Once checked and published:
--                                        [{url, path, w, h}]. Only a published entry (one with url) is ever served.
--   ad_creatives.audio_path/audio_url - the optional track: its storage path, and its public address once published.
--   ad_creatives.audio_seconds        - the length of the track as read in the browser (the player cuts it at the 15 s of the show).
--
-- The slideshow is offered on the Reward video and the Download complete formats (the full-screen reward moments). The admin can
-- switch it on or off per format like image and video.
-- No semicolon appears inside any quoted string in this file. The function is LAST (DDL after a dollar-quote is skipped).

alter table public.ad_creatives add column if not exists slides jsonb;
alter table public.ad_creatives add column if not exists audio_path text;
alter table public.ad_creatives add column if not exists audio_url text;
alter table public.ad_creatives add column if not exists audio_seconds numeric;

alter table public.ad_creatives drop constraint if exists ad_creatives_media_chk;
alter table public.ad_creatives add constraint ad_creatives_media_chk check (media_type in ('image', 'video', 'slides'));
alter table public.ad_creatives drop constraint if exists ad_creatives_slides_chk;
alter table public.ad_creatives add constraint ad_creatives_slides_chk check (slides is null or (jsonb_typeof(slides) = 'array' and jsonb_array_length(slides) between 1 and 5));

alter table public.ad_formats drop constraint if exists ad_formats_media_chk;
alter table public.ad_formats add constraint ad_formats_media_chk check (media_types <@ array['image', 'video', 'slides']::text[] and cardinality(media_types) > 0);

update public.ad_formats
   set media_types = array_append(media_types, 'slides')
 where code in ('REWARD_VIDEO', 'DOWNLOAD_COMPLETED_INTERSTITIAL')
   and not ('slides' = any (media_types));

-- the track is stored beside the images, in both buckets (added once, the existing types kept)
update storage.buckets
   set allowed_mime_types = (select array_agg(distinct t) from unnest(allowed_mime_types || array['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav']::text[]) as t)
 where id in ('ad-creatives', 'ad-creatives-staging')
   and allowed_mime_types is not null;

comment on column public.ad_creatives.slides is 'A slideshow creative (media_type slides, 0334): its 2 to 5 images in order. Staged: path and mime. Published: url, path, w, h.';
comment on column public.ad_creatives.audio_url is 'A slideshow creative''s own audio track, public once checked (0334). Null = silent.';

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
        'slot_number', (select min(sl.slot_number) from public.ad_slots sl
                         where sl.campaign_id = c.id and sl.placement_id = c.placement_id and sl.status = 'assigned'),
        'creatives', coalesce((select jsonb_agg(jsonb_build_object(
            'id', cr.id, 'format_code', cr.format_code, 'media_type', cr.media_type,
            'media_url', cr.media_url, 'thumbnail_url', cr.thumbnail_url,
            'destination_url', cr.destination_url, 'headline', cr.headline, 'description', cr.description,
            'duration_seconds', cr.duration_seconds, 'width', cr.width, 'height', cr.height,
            'file_size_bytes', cr.file_size_bytes, 'status', cr.status,
            'validation_status', cr.validation_status, 'url_validation_status', cr.url_validation_status,
            -- 0334: the published slides of a slideshow (public addresses only) and its track
            'slides', (select jsonb_agg(sl.value -> 'url' order by sl.ordinality)
                         from jsonb_array_elements(coalesce(cr.slides, '[]'::jsonb)) with ordinality as sl(value, ordinality)
                        where sl.value ? 'url'),
            'audio_url', cr.audio_url)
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
