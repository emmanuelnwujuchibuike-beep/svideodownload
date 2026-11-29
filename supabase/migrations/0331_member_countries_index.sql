-- 0331: make Admin -> Signed-in users -> "Top country, week by week" answer in under a second.
--
-- Owner, 2026-11-29: "even after running the migration am still seeing this" (the weekly history "can't be read yet").
-- 0330's admin_member_countries() was there and worked, but it took 12 s: it read every event of the last 8 weeks
-- (about 514,000 rows in a 569 MB table) to find the roughly 125,000 from signed-in members, and the admin request gave up first.
--
-- This index holds only those rows (signed in, not a bot, with a country), ordered by time and carrying the two columns
-- the function counts, so the function reads the index alone and never the table.
-- A plain CREATE INDEX (the migration runner wraps statements in a transaction, where CONCURRENTLY is not allowed). It
-- builds from ~125,000 rows in a few seconds, and analytics writes wait only that long.

create index if not exists analytics_events_member_country_idx
  on public.analytics_events (received_at)
  include (user_id, country)
  where user_id is not null and is_bot = false and country is not null and country <> '';
