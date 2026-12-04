-- 0339 - the download figures behind the count beside the paste box (owner, 2026-12-04: "the total download in the
-- paste box doesn't update on refresh every download, and it doesn't show the last 24 hours, and I want it clickable
-- ... when it opens it shows the full details of top downloads by platform and time").
--
-- ONE call answers everything the badge and its sheet show, from the rows themselves (one row per FILE, so a post with 6
-- media saved counts 6):
--   total, last_24h, last_7d, last_30d   - counts of public.downloads
--   platforms                            - all-time per platform (platform_stats, kept by the bump trigger) with each
--                                          platform's last 24 hours, the 12 largest
--   hours                                - the last 24 hours, one bucket per hour (oldest first)
-- The time ranges read public.downloads through downloads_created_at_idx (0139). Read by the server only (service
-- role); the public route caches the answer at the CDN for 30 seconds, so a refresh shows new downloads within that.
-- No semicolon appears inside any quoted string in this file. The function is LAST.

create or replace function public.public_download_stats() returns jsonb
language sql stable security definer set search_path = public as $$
  with recent as (
    select platform, created_at from public.downloads where created_at > now() - interval '24 hours'
  ), per_platform as (
    select ps.platform, ps.total_downloads as total,
           (select count(*) from recent r where r.platform = ps.platform) as last_24h
      from public.platform_stats ps
     where ps.total_downloads > 0
     order by ps.total_downloads desc
     limit 12
  ), hours as (
    select g.h, (select count(*) from recent r where r.created_at >= g.h and r.created_at < g.h + interval '1 hour') as n
      from generate_series(date_trunc('hour', now()) - interval '23 hours', date_trunc('hour', now()), interval '1 hour') as g(h)
  )
  select jsonb_build_object(
    'total', (select count(*) from public.downloads),
    'last_24h', (select count(*) from recent),
    'last_7d', (select count(*) from public.downloads where created_at > now() - interval '7 days'),
    'last_30d', (select count(*) from public.downloads where created_at > now() - interval '30 days'),
    'platforms', coalesce((select jsonb_agg(jsonb_build_object('platform', platform, 'total', total, 'last_24h', last_24h)) from per_platform), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('at', h, 'n', n) order by h) from hours), '[]'::jsonb),
    'at', now());
$$;

do $$
begin
  revoke all on function public.public_download_stats() from public, anon, authenticated;
  grant execute on function public.public_download_stats() to service_role;
end $$;
