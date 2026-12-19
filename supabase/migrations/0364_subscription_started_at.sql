-- ═══════════════════════════════════════════════════════════════════════════
--  0364 — When a member subscribed (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-12-19: "in admin dashboard where it shows subscribers, make admin to be able to see the date users
-- subscribe and date their subscription will expire and other subscriptions details."
--
-- subscriptions had no start date: updated_at moves on every renewal and webhook. started_at is the moment the row
-- became a paid plan (from free, cancelled or a different plan), written by a trigger so EVERY path that grants a plan
-- (Paystack, wallet, Apple, admin grant, trials) records it without each having to remember.
--
-- Backfill uses evidence only (truth rule — never an invented date):
--   · welcomed_at — the welcome email goes out at the moment of subscribing (Paystack, wallet).
--   · a one-month grant written once and never touched since: updated_at is exactly current_period_end minus a month,
--     so updated_at IS the grant's moment.
-- Anything else stays null and the dashboard says "not recorded".
--
-- Safe to run twice.

alter table public.subscriptions add column if not exists started_at timestamptz;

comment on column public.subscriptions.started_at is 'When this member''s current paid plan began (0364): set by trg_subscriptions_started_at when the row becomes an active paid plan, or changes plan. Null = began before this was recorded.';

create or replace function public.subscriptions_started_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status::text in ('active', 'trialing') and new.plan::text <> 'free' then
    if tg_op = 'INSERT' then
      new.started_at := coalesce(new.started_at, now());
    elsif old.status::text not in ('active', 'trialing') or old.plan::text = 'free' or old.plan::text <> new.plan::text then
      new.started_at := now();
    else
      new.started_at := coalesce(new.started_at, old.started_at);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_subscriptions_started_at on public.subscriptions;
create trigger trg_subscriptions_started_at before insert or update on public.subscriptions
  for each row execute function public.subscriptions_started_at();

update public.subscriptions
   set started_at = case
     when welcomed_at is not null then welcomed_at
     when current_period_end is not null and abs(extract(epoch from (current_period_end - interval '1 month') - updated_at)) < 60 then updated_at
   end
 where started_at is null and status::text in ('active', 'trialing') and plan::text <> 'free';
