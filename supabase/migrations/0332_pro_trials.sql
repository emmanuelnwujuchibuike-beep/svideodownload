-- 0332 - the Pro free trial, foundation (Phase 4B, owner-approved 2026-11-30)
--
-- One row per card-verification ATTEMPT in public.pro_trials. A member pays a small card-check fee through Paystack,
-- the server verifies the exact transaction and a REUSABLE card authorization, and only then the trial is activated:
-- the member's subscriptions row becomes provider paystack_trial, status trialing, plan pro, ending at the trial end.
-- Nothing is scheduled at Paystack during a trial. Conversion (the first Pro charge on the saved card) comes later.
--
-- Rules this file makes true in the database, whatever the app does:
--   one trial per account, forever          partial unique index on (user_id) where consumed_at is not null
--   one open checkout per account            partial unique index on (user_id) where status = initiated
--   failed, abandoned, non-reusable          never consume the trial (consumed_at stays null, enforced by a check)
--   another provider's live plan             is never overwritten (activation refuses, expiry only closes trial rows)
--   cancel and conversion                    cannot both win (both are compare-and-set on status under a row lock)
--   a shortened duration                     never moves the end before the consented charge date or change time + 24 h
--   card credentials                         service role only - RLS on with NO policies, table privileges revoked
--
-- Order matters for the migration runner: plain DDL first, every dollar-quoted function and DO block LAST.
-- No semicolon appears inside any quoted string in this file.

create table if not exists public.pro_trials (
  id                        uuid primary key default gen_random_uuid(),
  user_id                   uuid not null references auth.users (id) on delete cascade,
  reference                 text not null unique,
  status                    text not null default 'initiated',
  fee_minor                 bigint not null,
  fee_currency              text not null,
  fee_shown_minor           bigint not null,
  fee_shown_currency        text not null,
  ngn_per_usd               numeric not null,
  duration_days_at_start    integer not null,
  paystack_txn_id           bigint,
  verified_at               timestamptz,
  customer_code             text,
  customer_email            text,
  authorization_code        text,
  card_last4                text,
  card_brand                text,
  card_country              text,
  card_sig_hash             text,
  started_at                timestamptz,
  consented_charge_at       timestamptz,
  min_end_at                timestamptz,
  ends_at                   timestamptz,
  cancelled_at              timestamptz,
  conversion_reference      text unique,
  conversion_attempted_at   timestamptz,
  conversion_amount_minor   bigint,
  conversion_currency       text,
  converted_at              timestamptz,
  subscription_code         text,
  subscription_email_token  text,
  subscription_created_at   timestamptz,
  failure_reason            text,
  reminder_sent_at          timestamptz,
  chargeback_at             timestamptz,
  consumed_at               timestamptz,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);

alter table public.pro_trials drop constraint if exists pro_trials_status_chk;
alter table public.pro_trials add constraint pro_trials_status_chk check (status in ('initiated', 'abandoned', 'failed', 'not_reusable', 'refused', 'active', 'cancelled', 'converting', 'converted', 'conversion_failed', 'action_required', 'expired'));
alter table public.pro_trials drop constraint if exists pro_trials_money_chk;
alter table public.pro_trials add constraint pro_trials_money_chk check (fee_minor > 0 and fee_shown_minor > 0 and ngn_per_usd > 0 and duration_days_at_start between 1 and 30);
-- a trial is consumed exactly when it reached a consumed state - never on a failed, abandoned or non-reusable attempt
alter table public.pro_trials drop constraint if exists pro_trials_consumed_chk;
alter table public.pro_trials add constraint pro_trials_consumed_chk check ((consumed_at is null) = (status in ('initiated', 'abandoned', 'failed', 'not_reusable', 'refused')));
-- a consumed trial always has its dates and the reusable authorization it was activated with
alter table public.pro_trials drop constraint if exists pro_trials_active_facts_chk;
alter table public.pro_trials add constraint pro_trials_active_facts_chk check (consumed_at is null or (started_at is not null and consented_charge_at is not null and ends_at is not null and authorization_code is not null));

create unique index if not exists pro_trials_one_consumed_per_user_uidx on public.pro_trials (user_id) where consumed_at is not null;
create unique index if not exists pro_trials_one_open_per_user_uidx on public.pro_trials (user_id) where status = 'initiated';
create index if not exists pro_trials_running_idx on public.pro_trials (status, ends_at) where status in ('active', 'cancelled', 'converting');
create index if not exists pro_trials_user_recent_idx on public.pro_trials (user_id, created_at desc);
create index if not exists pro_trials_card_sig_idx on public.pro_trials (card_sig_hash, created_at) where card_sig_hash is not null;

alter table public.pro_trials enable row level security;
revoke all on table public.pro_trials from public, anon, authenticated;
grant select, insert, update, delete on table public.pro_trials to service_role;

comment on table public.pro_trials is 'Pro free trial attempts (0332). One row per card-verification attempt. Holds a reusable card authorization - service role only, no RLS policies, never exported.';
comment on column public.pro_trials.authorization_code is 'Paystack reusable authorization code. A credential - never returned to a client, never logged, never exported.';
comment on column public.pro_trials.card_sig_hash is 'sha256 of the Paystack card signature. Used only for alert-only duplicate-card detection, never to block anyone.';
comment on column public.pro_trials.consented_charge_at is 'The first-charge date the member agreed to at activation. A later shorter duration never moves the end before it.';
comment on column public.pro_trials.min_end_at is 'Floor set by an admin duration change - the change time plus 24 hours.';

-- ───────────────────────────── functions (dollar-quoted, after every plain statement) ─────────────────────────────

-- The trial end: original start + the CURRENT duration, never before the consented charge date or the change floor.
create or replace function public.pro_trial_effective_end(p_started timestamptz, p_days integer, p_consented timestamptz, p_min_end timestamptz)
returns timestamptz language sql immutable as $$
  select greatest(p_started + make_interval(days => p_days), p_consented, p_min_end)
$$;

-- Whether the member holds a live plan that is NOT a trial (mirrors lib/monetization/plan.ts). Unknown providers count as
-- live here on purpose - the trial must never overwrite a row it does not understand.
create or replace function public.pro_trial_other_plan_current(p_user uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
     where s.user_id = p_user
       and s.status::text in ('active', 'trialing')
       and s.plan::text <> 'free'
       and s.provider <> 'paystack_trial'
       and case s.provider
             when 'paystack' then (not s.cancel_at_period_end or s.current_period_end is null or s.current_period_end > p_now)
             when 'manual' then (s.current_period_end is null or s.current_period_end > p_now)
             when 'wallet' then (s.current_period_end is not null and s.current_period_end > p_now)
             when 'flutterwave' then (s.current_period_end is not null and s.current_period_end + case when s.cancel_at_period_end then interval '0 days' else interval '3 days' end > p_now)
             else true
           end
  )
$$;

-- Start a card-verification attempt. Never consumes the trial. One open attempt per member, an attempt older than
-- 30 minutes is abandoned so a closed browser tab never locks the account.
create or replace function public.begin_pro_trial_attempt(
  p_user uuid, p_reference text, p_fee_minor bigint, p_fee_currency text, p_fee_shown_minor bigint, p_fee_shown_currency text,
  p_rate numeric, p_duration_days integer, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_open public.pro_trials%rowtype;
  v_id uuid;
begin
  if p_user is null or coalesce(p_reference, '') = '' or coalesce(p_fee_minor, 0) <= 0 or coalesce(p_fee_shown_minor, 0) <= 0
     or coalesce(p_rate, 0) <= 0 or coalesce(p_duration_days, 0) not between 1 and 30 or coalesce(p_fee_currency, '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pro_trial:' || p_user::text, 0));
  if exists (select 1 from public.pro_trials where user_id = p_user and consumed_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;
  if public.pro_trial_other_plan_current(p_user, p_now) then
    return jsonb_build_object('ok', false, 'reason', 'has_plan');
  end if;
  select * into v_open from public.pro_trials where user_id = p_user and status = 'initiated' for update;
  if found then
    if v_open.created_at > p_now - interval '30 minutes' then
      return jsonb_build_object('ok', false, 'reason', 'open_attempt', 'reference', v_open.reference);
    end if;
    update public.pro_trials set status = 'abandoned', failure_reason = 'superseded', updated_at = p_now where id = v_open.id;
  end if;
  insert into public.pro_trials (user_id, reference, status, fee_minor, fee_currency, fee_shown_minor, fee_shown_currency, ngn_per_usd, duration_days_at_start, created_at, updated_at)
  values (p_user, p_reference, 'initiated', p_fee_minor, upper(p_fee_currency), p_fee_shown_minor, upper(p_fee_shown_currency), p_rate, p_duration_days, p_now, p_now)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'reference', p_reference);
end $$;

-- Activate a trial from a payment the SERVER verified with Paystack. Consumes the trial only when the amount and currency
-- match the pinned attempt, the channel is card, the authorization is reusable, the member never consumed a trial and
-- holds no other live plan. Idempotent on the same Paystack transaction.
create or replace function public.activate_pro_trial(
  p_reference text, p_txn_id bigint, p_amount_minor bigint, p_currency text, p_channel text, p_reusable boolean,
  p_customer_code text, p_customer_email text, p_authorization_code text, p_card_last4 text, p_card_brand text,
  p_card_country text, p_card_sig_hash text, p_duration_days integer, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
  v_consented timestamptz;
  v_end timestamptz;
begin
  if coalesce(p_duration_days, 0) not between 1 and 30 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into v from public.pro_trials where reference = p_reference for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if v.consumed_at is not null then
    if v.paystack_txn_id is not distinct from p_txn_id then
      return jsonb_build_object('ok', true, 'already', true, 'id', v.id, 'ends_at', v.ends_at);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;
  if v.status not in ('initiated', 'abandoned') then
    return jsonb_build_object('ok', false, 'reason', v.status);
  end if;
  if p_amount_minor is distinct from v.fee_minor or upper(coalesce(p_currency, '')) <> v.fee_currency then
    update public.pro_trials set status = 'failed', failure_reason = 'amount_mismatch', paystack_txn_id = p_txn_id, verified_at = p_now, updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;
  if coalesce(p_channel, '') <> 'card' or p_reusable is not true or coalesce(p_authorization_code, '') = '' then
    update public.pro_trials
       set status = 'not_reusable', failure_reason = case when coalesce(p_channel, '') <> 'card' then 'not_card' else 'not_reusable' end,
           paystack_txn_id = p_txn_id, verified_at = p_now, card_last4 = p_card_last4, card_brand = p_card_brand,
           card_country = p_card_country, card_sig_hash = p_card_sig_hash, updated_at = p_now
     where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'not_reusable');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pro_trial:' || v.user_id::text, 0));
  if exists (select 1 from public.pro_trials where user_id = v.user_id and consumed_at is not null) then
    update public.pro_trials set status = 'refused', failure_reason = 'already_used', paystack_txn_id = p_txn_id, verified_at = p_now, card_sig_hash = p_card_sig_hash, updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;
  perform 1 from public.subscriptions where user_id = v.user_id for update;
  if public.pro_trial_other_plan_current(v.user_id, p_now) then
    update public.pro_trials set status = 'refused', failure_reason = 'has_plan', paystack_txn_id = p_txn_id, verified_at = p_now, card_sig_hash = p_card_sig_hash, updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'has_plan');
  end if;
  v_consented := p_now + make_interval(days => v.duration_days_at_start);
  v_end := public.pro_trial_effective_end(p_now, p_duration_days, v_consented, null);
  update public.pro_trials
     set status = 'active', paystack_txn_id = p_txn_id, verified_at = p_now, customer_code = p_customer_code,
         customer_email = p_customer_email, authorization_code = p_authorization_code, card_last4 = p_card_last4,
         card_brand = p_card_brand, card_country = p_card_country, card_sig_hash = p_card_sig_hash, started_at = p_now,
         consented_charge_at = v_consented, ends_at = v_end, consumed_at = p_now, failure_reason = null, updated_at = p_now
   where id = v.id;
  insert into public.subscriptions (user_id, plan, status, provider, customer_ref, current_period_end, cancel_at_period_end, last_reference, updated_at)
  values (v.user_id, 'pro', 'trialing', 'paystack_trial', p_customer_code, v_end, false, v.reference, p_now)
  on conflict (user_id) do update
     set plan = 'pro', status = 'trialing', provider = 'paystack_trial', customer_ref = excluded.customer_ref,
         subscription_ref = null, email_token = null, current_period_end = excluded.current_period_end,
         cancel_at_period_end = false, last_reference = excluded.last_reference, updated_at = excluded.updated_at;
  update public.profiles set role = 'pro' where id = v.user_id and role is distinct from 'admin' and role is distinct from 'pro';
  return jsonb_build_object('ok', true, 'id', v.id, 'ends_at', v_end, 'consented_charge_at', v_consented);
end $$;

-- The member cancels: no conversion charge will happen, Pro stays until the trial end. Only an ACTIVE trial (one whose
-- conversion has not been claimed) can be cancelled, and only by its own member.
create or replace function public.cancel_pro_trial(p_user uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
begin
  select * into v from public.pro_trials where user_id = p_user and consumed_at is not null for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_trial');
  end if;
  if v.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'already', true, 'id', v.id, 'ends_at', v.ends_at);
  end if;
  if v.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', v.status);
  end if;
  update public.pro_trials set status = 'cancelled', cancelled_at = p_now, updated_at = p_now where id = v.id;
  update public.subscriptions set cancel_at_period_end = true, updated_at = p_now
   where user_id = p_user and provider = 'paystack_trial' and status::text = 'trialing';
  return jsonb_build_object('ok', true, 'id', v.id, 'ends_at', v.ends_at);
end $$;

-- Claim a due trial for its conversion charge (compare-and-set active to converting). A cancelled trial can never be
-- claimed, and a member who meanwhile holds another live plan is never charged.
create or replace function public.claim_trial_conversion(p_trial uuid, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
  v_ref text;
begin
  select * into v from public.pro_trials where id = p_trial for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if v.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', v.status);
  end if;
  if v.ends_at > p_now then
    return jsonb_build_object('ok', false, 'reason', 'not_due');
  end if;
  if public.pro_trial_other_plan_current(v.user_id, p_now) then
    update public.pro_trials set status = 'expired', failure_reason = 'superseded_by_plan', updated_at = p_now where id = v.id;
    return jsonb_build_object('ok', false, 'reason', 'superseded_by_plan');
  end if;
  v_ref := coalesce(v.conversion_reference, 'frenz_trialconv_' || replace(v.id::text, '-', ''));
  update public.pro_trials set status = 'converting', conversion_reference = v_ref, conversion_attempted_at = p_now, updated_at = p_now where id = v.id;
  return jsonb_build_object('ok', true, 'id', v.id, 'reference', v_ref);
end $$;

-- Record the outcome of a claimed conversion. success: the member becomes an ordinary Paystack Pro row (only if the row
-- is still the trial's). failed or action_required: the trial access ends at its end, with no grace.
create or replace function public.finish_trial_conversion(
  p_trial uuid, p_outcome text, p_amount_minor bigint, p_currency text, p_paid_at timestamptz, p_period_end timestamptz,
  p_reason text, p_now timestamptz default now()
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.pro_trials%rowtype;
  v_rows integer;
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
           conversion_currency = upper(p_currency), failure_reason = null, updated_at = p_now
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
    return jsonb_build_object('ok', true, 'id', v.id);
  elsif p_outcome in ('failed', 'action_required') then
    update public.pro_trials
       set status = case when p_outcome = 'failed' then 'conversion_failed' else 'action_required' end,
           failure_reason = left(coalesce(p_reason, p_outcome), 200), updated_at = p_now
     where id = v.id;
    update public.subscriptions set cancel_at_period_end = true, updated_at = p_now
     where user_id = v.user_id and provider = 'paystack_trial' and status::text = 'trialing';
    return jsonb_build_object('ok', true, 'id', v.id, 'status', case when p_outcome = 'failed' then 'conversion_failed' else 'action_required' end);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'invalid');
end $$;

-- An admin changed the trial duration. Every RUNNING trial (active or cancelled, end still ahead) is re-dated:
-- end = max(start + new duration, consented charge date, change time + 24 h). Lengthening applies at once, shortening
-- never moves anyone before the date they agreed to. Trials already due, converting or finished are untouched.
create or replace function public.set_pro_trial_duration(p_days integer, p_changed_at timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if coalesce(p_days, 0) not between 1 and 30 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  with moved as (
    update public.pro_trials t
       set min_end_at = greatest(coalesce(t.min_end_at, p_changed_at), p_changed_at + interval '24 hours'),
           ends_at = public.pro_trial_effective_end(t.started_at, p_days, t.consented_charge_at, greatest(coalesce(t.min_end_at, p_changed_at), p_changed_at + interval '24 hours')),
           updated_at = p_changed_at
     where t.status in ('active', 'cancelled') and t.ends_at > p_changed_at
     returning t.user_id, t.ends_at
  ), synced as (
    update public.subscriptions s set current_period_end = moved.ends_at, updated_at = p_changed_at
      from moved
     where s.user_id = moved.user_id and s.provider = 'paystack_trial' and s.status::text = 'trialing'
     returning s.user_id
  )
  select count(*) into v_count from moved;
  return jsonb_build_object('ok', true, 'moved', v_count);
end $$;

-- Close what has ended: cancelled trials past their end, and active trials past end + grace that were never converted.
-- Then close every trial plan row whose trial is no longer running. Never touches another provider's row.
create or replace function public.expire_pro_trials(p_limit integer default 200, p_now timestamptz default now(), p_grace interval default interval '6 hours')
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_expired integer;
begin
  with due as (
    select id from public.pro_trials
     where (status = 'cancelled' and ends_at <= p_now) or (status = 'active' and ends_at + p_grace <= p_now)
     order by ends_at
     limit greatest(coalesce(p_limit, 200), 1)
     for update skip locked
  )
  update public.pro_trials t
     set status = 'expired', failure_reason = case when t.status = 'active' then 'not_converted' else t.failure_reason end, updated_at = p_now
    from due
   where t.id = due.id;
  get diagnostics v_expired = row_count;
  with closed as (
    update public.subscriptions s
       set status = 'canceled', plan = 'free', cancel_at_period_end = false, updated_at = p_now
     where s.provider = 'paystack_trial' and s.status::text = 'trialing' and s.current_period_end <= p_now
       and not exists (select 1 from public.pro_trials t where t.user_id = s.user_id and t.status in ('active', 'converting'))
     returning s.user_id
  )
  update public.profiles p set role = 'user' from closed where p.id = closed.user_id and p.role = 'pro';
  return v_expired;
end $$;

-- Service role only: every function above, and nothing granted to anon or authenticated.
do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('pro_trial_effective_end', 'pro_trial_other_plan_current', 'begin_pro_trial_attempt', 'activate_pro_trial',
                         'cancel_pro_trial', 'claim_trial_conversion', 'finish_trial_conversion', 'set_pro_trial_duration', 'expire_pro_trials')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
