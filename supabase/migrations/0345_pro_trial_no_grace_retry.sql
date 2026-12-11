-- 0345 - the Pro trial charge has NO grace, and a declined card is retried for 7 days (owner, 2026-12-10)
--
-- Owner: "Paystack should deduct instantly on 3 days, exactly the time the trial started ... not even for 1 minute.
-- If the card doesn't have enough balance the user should instantly be downgraded to free plan, and the card should
-- still be retrying for 7 days while the user is on free. If it doesn't pay before 7 days it stops."
--
--   charge on time    a per-minute Vercel cron (app/api/cron/pro-trial-charge) charges the trial the minute it ends
--   declined          the member is on Free at once: their trial plan row is closed and the "pro" label given back
--   retry             the same saved card is charged again every 6 hours until 7 days after the trial's end
--   paid in a retry   the member becomes an ordinary Paystack Pro member (finish_trial_conversion, success)
--   7 days pass       retries stop (next_retry_at null), nothing more is charged
--
-- Each retry has its OWN reference (frenz_trialconv_<id>_r<n>) because Paystack refuses a reused one.
-- Order: plain DDL first, every dollar-quoted function and DO block LAST. No semicolon inside any quoted string.

alter table public.pro_trials add column if not exists retry_count integer not null default 0;
alter table public.pro_trials add column if not exists next_retry_at timestamptz;
alter table public.pro_trials add column if not exists retry_until timestamptz;

create index if not exists pro_trials_retry_due_idx on public.pro_trials (next_retry_at) where status = 'conversion_failed' and next_retry_at is not null;

comment on column public.pro_trials.next_retry_at is '0345: when the declined conversion is charged again (every 6 h, until retry_until). Null = no more retries.';
comment on column public.pro_trials.retry_until is '0345: the trial end + 7 days. No retry is made after it.';

-- Backfill: a card already declined within the last 7 days joins the retries now (the first retry on the next run).
update public.pro_trials
   set retry_until = ends_at + interval '7 days', next_retry_at = now(), updated_at = now()
 where status = 'conversion_failed' and retry_until is null and ends_at is not null and ends_at + interval '7 days' > now();

create or replace function public.finish_trial_conversion(
  p_trial uuid, p_outcome text, p_amount_minor bigint, p_currency text, p_paid_at timestamptz, p_period_end timestamptz,
  p_reason text, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
  v_rows integer;
  v_until timestamptz;
begin
  select * into v from public.pro_trials where id = p_trial for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if v.status = 'converted' and p_outcome = 'success' then
    return jsonb_build_object('ok', true, 'already', true, 'id', v.id);
  end if;
  if v.status <> 'converting' then
    return jsonb_build_object('ok', false, 'reason', v.status);
  end if;
  if p_outcome = 'success' then
    if coalesce(p_amount_minor, 0) <= 0 or coalesce(p_currency, '') = '' or p_paid_at is null or p_period_end is null or p_period_end <= p_paid_at then
      return jsonb_build_object('ok', false, 'reason', 'invalid');
    end if;
    update public.pro_trials
       set status = 'converted', converted_at = p_paid_at, conversion_amount_minor = p_amount_minor,
           conversion_currency = upper(p_currency), failure_reason = null, next_retry_at = null, updated_at = p_now
     where id = v.id;
    update public.subscriptions
       set provider = 'paystack', status = 'active', plan = 'pro', current_period_end = p_period_end,
           cancel_at_period_end = false, last_reference = v.conversion_reference, updated_at = p_now
     where user_id = v.user_id and provider = 'paystack_trial';
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      update public.pro_trials set failure_reason = 'plan_row_not_trial' where id = v.id;
      return jsonb_build_object('ok', true, 'id', v.id, 'review', 'plan_row_not_trial');
    end if;
    -- paid on a retry, after the member was moved to Free: give the label back
    update public.profiles set role = 'pro' where id = v.user_id and role = 'user';
    return jsonb_build_object('ok', true, 'id', v.id, 'retry', v.retry_count);
  elsif p_outcome in ('failed', 'action_required') then
    v_until := coalesce(v.retry_until, coalesce(v.ends_at, p_now) + interval '7 days');
    update public.pro_trials
       set status = case when p_outcome = 'failed' then 'conversion_failed' else 'action_required' end,
           failure_reason = left(coalesce(p_reason, p_outcome), 200),
           retry_until = v_until,
           next_retry_at = case when p_outcome = 'failed' and p_now + interval '6 hours' < v_until then p_now + interval '6 hours' else null end,
           updated_at = p_now
     where id = v.id;
    -- no grace: the member is on Free from this moment
    update public.subscriptions
       set status = 'canceled', plan = 'free', cancel_at_period_end = false, current_period_end = least(coalesce(current_period_end, p_now), p_now), updated_at = p_now
     where user_id = v.user_id and provider = 'paystack_trial';
    update public.profiles set role = 'user' where id = v.user_id and role = 'pro';
    return jsonb_build_object('ok', true, 'id', v.id, 'retry', v.retry_count, 'status', case when p_outcome = 'failed' then 'conversion_failed' else 'action_required' end);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'invalid');
end $$;

-- Claim a declined conversion for its next retry: conversion_failed, due, inside the 7 days, and no other plan bought
-- meanwhile. A fresh reference per retry. Compare-and-set under the row lock, so two runs never charge one retry twice.
create or replace function public.claim_trial_retry(p_trial uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
  v_ref text;
begin
  select * into v from public.pro_trials where id = p_trial for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if v.status <> 'conversion_failed' or v.next_retry_at is null or v.next_retry_at > p_now then
    return jsonb_build_object('ok', false, 'reason', 'not_due');
  end if;
  if v.retry_until is null or v.retry_until <= p_now then
    update public.pro_trials set next_retry_at = null, updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'window_over');
  end if;
  if public.pro_trial_other_plan_current(v.user_id, p_now) then
    update public.pro_trials set next_retry_at = null, failure_reason = 'superseded_by_plan', updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'superseded_by_plan');
  end if;
  v_ref := 'frenz_trialconv_' || replace(v.id::text, '-', '') || '_r' || (v.retry_count + 1)::text;
  update public.pro_trials
     set status = 'converting', conversion_reference = v_ref, conversion_attempted_at = p_now,
         retry_count = v.retry_count + 1, next_retry_at = null, updated_at = p_now
   where id = v.id;
  return jsonb_build_object('ok', true, 'id', v.id, 'reference', v_ref, 'retry', v.retry_count + 1);
end $$;

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in ('finish_trial_conversion', 'claim_trial_retry')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
