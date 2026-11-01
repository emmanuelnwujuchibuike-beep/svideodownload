-- ═══════════════════════════════════════════════════════════════════════════
--  0315 — Likes per creator, in one read, for the Exclusive hero (2026-11-01)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-01: the Exclusive page's "Your subscriptions" hero shows each
-- creator's card with their likes and followers. Followers is a stored column
-- (profiles.followers_count). Likes is the profile page's own figure — the sum
-- of likes_count over the creator's published posts (lib/profile/hub-data.ts
-- creatorTotals) — but that reads every post row, once per creator, and a
-- PostgREST read past 1000 rows is cut short without an error, which would
-- show a wrong number. This sums in the database, for many creators at once.
--
-- The body is single-quoted on purpose: the migration runner skips any
-- statement that follows a dollar-quoted body, and the REVOKE below must run.
-- Server-only (service role): never executable by the browser.

create or replace function public.creator_like_totals(p_ids uuid[])
returns table (creator_id uuid, likes bigint)
language sql
stable
security definer
set search_path = public
as 'select p.publisher_id, coalesce(sum(p.likes_count), 0)::bigint from public.posts p where p.publisher_id = any(p_ids) and p.status = ''published'' group by p.publisher_id';

revoke all on function public.creator_like_totals(uuid[]) from public, anon, authenticated;
grant execute on function public.creator_like_totals(uuid[]) to service_role;
