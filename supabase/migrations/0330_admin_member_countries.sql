-- 0330: where signed-in members come from, week by week (Admin → Signed-in members).
--
-- Owner, 2026-11-28: "make in this area in admin section where admin can see where signed in users are from by
-- country, showing percentage of the highest to lowest, and show the period of which country has the highest - in 7
-- days users may come from Nigeria and the next 7 days users may come more from Ghana."
--
-- One aggregate in the database instead of paging weeks of raw events through the API: for each 7-day period
-- counted back from now (0 = the last 7 days), how many DISTINCT signed-in members were active from each country.
-- Bots excluded, rows without a country left out. Read only by the service role (the admin route).
--
-- 🔴 Written as ONE dollar-quoted block on purpose: the migration runner has skipped plain statements placed after a
-- function body (0130), so the function, its revoke and its grant all live inside the same DO block.

do $mig$
begin
  execute $fn$
    create or replace function public.admin_member_countries(p_weeks integer default 8)
    returns table (weeks_ago integer, country text, members bigint)
    language sql
    stable
    security definer
    set search_path = public
    set statement_timeout = '20s'
    as $body$
      select floor(extract(epoch from (now() - e.received_at)) / 604800)::integer as weeks_ago,
             upper(e.country) as country,
             count(distinct e.user_id) as members
        from public.analytics_events e
       where e.user_id is not null
         and e.is_bot = false
         and e.country is not null
         and e.country <> ''
         and e.received_at >= now() - make_interval(days => 7 * greatest(1, least(26, coalesce(p_weeks, 8))))
       group by 1, 2
    $body$
  $fn$;
  execute 'revoke all on function public.admin_member_countries(integer) from public, anon, authenticated';
  execute 'grant execute on function public.admin_member_countries(integer) to service_role';
end
$mig$;
