-- ═══════════════════════════════════════════════════════════════════════════
--  0316 — Exclusive (SUB) earnings become withdrawable after 24 WORKING hours (2026-11-01)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-01: "make sub withdrawal balance to be available for withdrawal after 24 working hours."
--
-- Until now a verified payment was withdrawable at once (holdDays 0, settle_sub_purchase released it in the same
-- transaction). Now, when a purchase FIRST becomes paid, a trigger sets its available_at to the paid moment plus
-- frenzRewards.sub.holdWorkingHours (default 24, 0 = at once as before) counted on WORKING days only: Monday to
-- Friday, Lagos time (no daylight saving). Paid Friday 15:00 = available Monday 15:00. Paid Saturday = Tuesday 00:00.
-- Public holidays are not known to the database and count as working days.
--
-- Nothing in the money changes: the same price is earned, it sits in pending_cents (shown as Clearing) until then,
-- and release_sub_earnings moves it to available — it already runs before every balance read and withdrawal, and the
-- reconcile cron's auto-withdrawal sweep already calls it for every creator with pending money.
-- settle_sub_purchase is NOT rewritten: its own "hold_days = 0 then release" call finds nothing matured yet.
-- A restored dispute (disputed -> paid) keeps its own rule: the trigger acts only on initiated/failed -> paid.
-- Purchases paid before this runs keep the available_at they had.
--
-- Additive and re-runnable. No semicolon inside any quoted string. Every dollar-quoted block is at the end.

alter table public.sub_purchases add column if not exists hold_working_hours integer;
comment on column public.sub_purchases.hold_working_hours is
  'Working hours (Mon-Fri, Lagos time) this payment was held before it became withdrawable (0316). Null = paid before 0316.';

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

-- p_from plus p_hours, counting only Monday to Friday in Lagos time
create or replace function public.sub_add_working_hours(p_from timestamptz, p_hours integer) returns timestamptz
language plpgsql stable set search_path = public as $$
declare
  v_local timestamp := p_from at time zone 'Africa/Lagos';
  v_left  interval := make_interval(hours => greatest(coalesce(p_hours, 0), 0));
  v_chunk interval;
begin
  -- at most 720 hours = 30 working days: the loop is bounded well past that
  for i in 1..200 loop
    exit when v_left <= interval '0';
    if extract(isodow from v_local) >= 6 then
      v_local := date_trunc('day', v_local) + interval '1 day';
    else
      v_chunk := least(v_left, date_trunc('day', v_local) + interval '1 day' - v_local);
      v_local := v_local + v_chunk;
      v_left := v_left - v_chunk;
    end if;
  end loop;
  return v_local at time zone 'Africa/Lagos';
end;
$$;

create or replace function public.sub_purchase_working_hours_hold() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_hours integer;
begin
  if new.status = 'paid' and old.status in ('initiated', 'failed') then
    begin
      select (value -> 'frenzRewards' -> 'sub' ->> 'holdWorkingHours')::integer into v_hours from public.settings where key = 'landing';
    exception when others then
      raise warning 'sub working-hours hold: unreadable setting, using 24: %', sqlerrm;
      v_hours := null;
    end;
    v_hours := least(greatest(coalesce(v_hours, 24), 0), 720);
    new.hold_working_hours := v_hours;
    if v_hours > 0 then
      new.available_at := greatest(coalesce(new.available_at, now()), public.sub_add_working_hours(coalesce(new.paid_at, now()), v_hours));
    end if;
  end if;
  return new;
end;
$$;

do $$
begin
  execute 'drop trigger if exists sub_purchases_working_hours_hold on public.sub_purchases';
  execute 'create trigger sub_purchases_working_hours_hold before update of status on public.sub_purchases for each row execute function public.sub_purchase_working_hours_hold()';
  execute 'revoke all on function public.sub_purchase_working_hours_hold() from public, anon, authenticated';
  execute 'revoke all on function public.sub_add_working_hours(timestamptz, integer) from public, anon, authenticated';
end;
$$;
