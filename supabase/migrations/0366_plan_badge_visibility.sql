-- ═══════════════════════════════════════════════════════════════════════════
--  0366 — Who can see your plan badge (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-12-19: "how users set up who can see their plan badge, ON by default". The Pro / Business badge beside
-- a member's name had one switch (0102 show_plan_badge). It becomes an audience: everyone (the default), followers,
-- friends, or nobody. show_plan_badge stays and is kept in step (false = nobody) for anything that still reads it.
-- Safe to run twice.

alter table public.privacy_settings add column if not exists plan_badge_visibility text not null default 'everyone';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'privacy_settings_plan_badge_visibility_check') then
    alter table public.privacy_settings add constraint privacy_settings_plan_badge_visibility_check
      check (plan_badge_visibility in ('everyone', 'followers', 'friends', 'nobody'));
  end if;
end
$$;
-- a member who had switched the badge off keeps it hidden
update public.privacy_settings set plan_badge_visibility = 'nobody' where show_plan_badge = false and plan_badge_visibility = 'everyone';
comment on column public.privacy_settings.plan_badge_visibility is 'Who sees the Pro / Business badge beside the name (0366): everyone (default), followers, friends, nobody. show_plan_badge mirrors it (nobody = false).';
