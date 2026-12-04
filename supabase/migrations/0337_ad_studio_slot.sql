-- 0337 - APPS STUDIO: a paid ad slot inside the Studio sheet (owner, 2026-12-03: "Make the Frenz studio page to show ads that
-- are set as all slot, including videos - 5 is the limit user can show there, above 5 shows elsewhere and not there and the
-- price gets reduced when the slot is filled ... Slot Price should be able to be set by admin ... user should be able to
-- advertise only website without image or video only on Studio page ... only apps should show there, no WhatsApp link or
-- Telegram link or Facebook or Instagram or Twitter link").
--
--   format STUDIO / placement studio_page  - 5 spots (the format slot count, which the admin can change). Its own buyers
--                                             come first, then All-slots campaigns aimed at every page fill the room left
--                                             (lib/ads-platform/eligibility.ts). A 6th All-slots ad keeps running in every
--                                             other slot and simply is not in the Studio.
--   media type link                         - a website-only ad: the card is the site's own preview (og:image, title,
--                                             description), read once when the advertiser adds the link. Studio only.
--   ad_platform_settings.studio_full_discount_percent
--                                           - set by the admin. While the Studio's 5 spots are all taken, a new All-slots
--                                             purchase no longer gets a Studio spot, so its price drops by this percent.
--                                             It is a real ad_promotions row (fixed id below) switched on and off by
--                                             ad_studio_sync(), so the catalog, the wizard estimate and the locked
--                                             database quote all read the same discount with no new pricing code.
--
-- No price is seeded: the slot is not for sale until the admin prices it (Admin, Ads, Pricing) - like every other slot.
-- Social destinations (WhatsApp, Telegram, Facebook, Instagram, Twitter or X) never take a Studio spot.
-- No semicolon appears inside any quoted string in this file. Functions and triggers are LAST.

alter table public.ad_creatives drop constraint if exists ad_creatives_media_chk;
alter table public.ad_creatives add constraint ad_creatives_media_chk check (media_type in ('image', 'video', 'slides', 'link'));

alter table public.ad_formats drop constraint if exists ad_formats_media_chk;
alter table public.ad_formats add constraint ad_formats_media_chk check (media_types <@ array['image', 'video', 'slides', 'link']::text[] and cardinality(media_types) > 0);

insert into public.ad_formats (code, name, media_types, width, height, rotation_seconds, slot_count, no_consecutive_repeat, max_duration_seconds, max_file_bytes, min_gap_seconds, sort_order) values
  ('STUDIO', 'Apps Studio', array['image', 'video', 'link'], 1280, 800, null, 5, false, 30, 10485760, 0, 6)
on conflict (code) do nothing;

update public.ad_formats
   set description = 'Your app or website in Apps Studio - the Recommended for you list people open from the Studio button. Use an image, a video, or just your website link.',
       recommendation = 'A website link, a 1280 x 800 image, or a video up to 30 seconds'
 where code = 'STUDIO' and description is null;

insert into public.ad_placements (code, name, description, format_code, page_scope, sort_order) values
  ('studio_page', 'Apps Studio', 'One of 5 spots in Apps Studio. Apps and websites only - no WhatsApp, Telegram, Facebook, Instagram or X links.', 'STUDIO', array['all_pages'], 6)
on conflict (code) do nothing;

update public.ad_placements
   set description = 'Every ad slot across Frenzsave except the top banner, rotating with the other ads in each. Includes Apps Studio while one of its 5 spots is free.'
 where code = 'all_slots'
   and description = 'Every ad slot across Frenzsave except the top banner, rotating with the other ads in each.';

alter table public.ad_platform_settings add column if not exists studio_full_discount_percent numeric(5, 2) not null default 0;
alter table public.ad_platform_settings drop constraint if exists ad_platform_settings_studio_discount_chk;
alter table public.ad_platform_settings add constraint ad_platform_settings_studio_discount_chk check (studio_full_discount_percent between 0 and 90);

-- the discount row: off until the Studio is full AND the admin set a percent
insert into public.ad_promotions (id, name, description, placement_id, discount_percent, enabled)
select '5d0d1000-0337-4000-8000-000000000337'::uuid, 'Studio is full',
       'All 5 Apps Studio spots are taken, so All slots costs less for now - your ad runs in every other slot.',
       p.id, 0, false
  from public.ad_placements p where p.code = 'all_slots'
on conflict (id) do nothing;

comment on column public.ad_platform_settings.studio_full_discount_percent is 'Apps Studio (0337): percent off All slots while every Studio spot is taken. 0 = no discount.';

create or replace function public.ad_is_social_destination(p_url text) returns boolean
language sql immutable as $$
  select coalesce(p_url, '') ~* '^https?://([a-z0-9-]+\.)*(whatsapp\.(com|net)|wa\.me|t\.me|telegram\.(me|org|dog)|facebook\.com|fb\.(com|me|watch)|m\.me|instagram\.com|instagr\.am|twitter\.com|x\.com|t\.co)([/:?#]|$)';
$$;

-- counts only, never who - the same openness as ad_slot_availability (0241)
create or replace function public.ad_studio_occupancy() returns jsonb
language sql stable security definer set search_path = public as $$
  with cap as (
    select greatest(0, coalesce(f.slot_count, s.default_slot_count))::integer as n,
           coalesce(s.studio_full_discount_percent, 0) as pct
      from public.ad_formats f cross join public.ad_platform_settings s
     where f.code = 'STUDIO' and s.id
  ), holders as (
    select c.id
      from public.ad_campaigns c
      join public.ad_placements p on p.id = c.placement_id
     where p.code in ('studio_page', 'all_slots')
       and c.status in ('paid', 'validating', 'active', 'paused')
       and (c.end_at is null or c.end_at > now())
       and (p.code = 'studio_page' or coalesce(cardinality(c.target_pages), 0) = 0 or 'all_pages' = any (c.target_pages))
       and not exists (select 1 from public.ad_creatives cr
                        where cr.campaign_id = c.id and cr.status = 'active' and public.ad_is_social_destination(cr.destination_url))
  )
  select jsonb_build_object(
    'capacity', coalesce((select n from cap), 0),
    'taken', least(coalesce((select n from cap), 0), (select count(*) from holders)::integer),
    'full', coalesce((select n from cap), 0) > 0 and (select count(*) from holders) >= coalesce((select n from cap), 0),
    'discount_percent', coalesce((select pct from cap), 0));
$$;

create or replace function public.ad_studio_sync() returns void
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := public.ad_studio_occupancy();
  v_pct numeric := coalesce((v ->> 'discount_percent')::numeric, 0);
  v_on boolean := coalesce((v ->> 'full')::boolean, false) and v_pct > 0;
begin
  update public.ad_promotions
     set discount_percent = v_pct, enabled = v_on, updated_at = now()
   where id = '5d0d1000-0337-4000-8000-000000000337'::uuid
     and (enabled is distinct from v_on or discount_percent is distinct from v_pct);
end;
$$;

create or replace function public.ad_studio_sync_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.ad_studio_sync();
  return null;
end;
$$;

do $$
begin
  drop trigger if exists ad_campaigns_studio_sync on public.ad_campaigns;
  create trigger ad_campaigns_studio_sync after insert or update of status, end_at, target_pages on public.ad_campaigns
    for each statement execute function public.ad_studio_sync_trigger();
  drop trigger if exists ad_settings_studio_sync on public.ad_platform_settings;
  create trigger ad_settings_studio_sync after update of studio_full_discount_percent on public.ad_platform_settings
    for each statement execute function public.ad_studio_sync_trigger();
  revoke all on function public.ad_studio_occupancy() from public;
  grant execute on function public.ad_studio_occupancy() to anon, authenticated, service_role;
  revoke all on function public.ad_studio_sync() from public, anon, authenticated;
  grant execute on function public.ad_studio_sync() to service_role;
  perform public.ad_studio_sync();
end $$;
