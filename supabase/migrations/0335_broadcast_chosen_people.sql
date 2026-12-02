-- 0335 - an admin broadcast can go to CHOSEN PEOPLE as well as everyone or one plan (owner, 2026-12-02: "make admin can send to
-- all or some or free or pro or business users alone ... the messages should be instant and not any schedule").
--
-- target_plan gains people (the admin picked the members by name). The recipients themselves are the notification rows the send
-- writes, as for every other broadcast.
-- No semicolon appears inside any quoted string in this file.

alter table public.notification_broadcasts drop constraint if exists notification_broadcasts_target_plan_check;
alter table public.notification_broadcasts add constraint notification_broadcasts_target_plan_check
  check (target_plan in ('all', 'free', 'pro', 'business', 'people'));
