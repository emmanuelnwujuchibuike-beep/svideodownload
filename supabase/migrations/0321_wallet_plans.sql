-- ═══════════════════════════════════════════════════════════════════════════
--  0321 — AI plans and Pro / Business paid from the Frenz Coin wallet, renewed from it (2026-11-03)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-03: "they fund Wallet and subscribe from wallet, but I want renew should be automatically from the
-- wallet if they have enough balance, if they don't it should send them a fail email." 0320 did Exclusive; this is the
-- plans. A wallet plan is one PAID PERIOD (a month, or a year for a yearly plan) — like the AI-credits plan of 0192 and
-- the one-off month of 2026-10-24 — with provider 'wallet' and cancel_at_period_end = true: nothing charges a card, it
-- ends exactly at its end unless the member's "renew from my wallet" sweep buys the next period first (0320's
-- coin_autorenewals, kinds ai_plan / site_plan).
--
--   buy_plan_with_coins   ONE transaction: coin standing, the member's plan row locked, never beside a card plan that
--                         keeps charging, never a lower or equal plan while one is running, a renewal of the SAME wallet
--                         plan only inside the renewal window (extends from its end), AVAILABLE coins only, the 'purchase'
--                         ledger row (0320), the plan row (and for Pro / Business the member's role), the audit row
--   expire_wallet_plans   the sweep: a wallet plan past its end is closed (status canceled) and a site plan's role goes
--                         back to 'user' — under the row lock, so a renewal committed first wins
--
-- 1 FC = $1: the price is the plan's US-dollar price (the app offers the wallet only when that price IS dollars).
-- Service role only. Run by hand AFTER 0320. Order: plain DDL first, functions last. No semicolon inside any quoted string.

comment on column public.subscriptions.provider is 'Which rail bills the site plan: paystack | flutterwave (0274) | wallet (0321, one period paid with Frenz Coin, never charges a card).';

create or replace function public.buy_plan_with_coins(
  p_user uuid, p_target text, p_plan text, p_cents bigint, p_interval text, p_source text, p_label text, p_renew_window_days integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_block    text;
  v_rank     integer;
  v_cur      record;
  v_cur_rank integer := 0;
  v_active   boolean := false;
  v_renewal  boolean := false;
  v_start    timestamptz;
  v_end      timestamptz;
  v_bal      public.ai_product_balances%rowtype;
  v_avail    bigint;
  v_after    bigint;
  v_ledger   uuid;
  v_ref      text;
begin
  if p_user is null or p_target is null or p_target not in ('ai_plan', 'site_plan') or p_cents is null or p_cents <= 0
     or p_interval is null or p_interval not in ('monthly', 'yearly') or p_source is null or p_source not in ('member', 'auto') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_rank := case when p_target = 'ai_plan' then (case p_plan when 'ai_max' then 2 when 'ai_pro' then 1 else 0 end)
                 else (case p_plan when 'business' then 2 when 'pro' then 1 else 0 end) end;
  if v_rank = 0 then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  v_block := public.coin_wallet_block_reason(p_user);
  if v_block is not null then return jsonb_build_object('ok', false, 'reason', v_block); end if;
  -- one purchase of this member's plan at a time (a tap and the renewal sweep queue here)
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_plan:' || p_target || ':' || p_user::text, 0));

  if p_target = 'ai_plan' then
    select plan::text as plan, status::text as status, provider, current_period_end, cancel_at_period_end into v_cur
      from public.ai_subscriptions where user_id = p_user for update;
  else
    select plan::text as plan, status::text as status, provider, current_period_end, cancel_at_period_end into v_cur
      from public.subscriptions where user_id = p_user for update;
  end if;
  if found then
    v_active := v_cur.status in ('active', 'trialing') and (v_cur.current_period_end is null or v_cur.current_period_end > now());
    v_cur_rank := case v_cur.plan when 'ai_max' then 2 when 'business' then 2 when 'ai_pro' then 1 when 'pro' then 1 else 0 end;
  end if;
  -- a card subscription that keeps charging: never a second plan beside it (the member cancels it first)
  if v_active and v_cur.provider in ('paystack', 'flutterwave') and not coalesce(v_cur.cancel_at_period_end, false) then
    return jsonb_build_object('ok', false, 'reason', 'card_subscription_active');
  end if;
  if v_active and v_cur.provider = 'wallet' and v_cur.plan = p_plan and v_cur.current_period_end is not null then
    -- renewing the same wallet plan: only inside the window, and from its end (no day is lost or paid twice)
    if v_cur.current_period_end > now() + make_interval(days => greatest(0, coalesce(p_renew_window_days, 3))) then
      return jsonb_build_object('ok', false, 'reason', 'already_on_plan', 'period_end', v_cur.current_period_end);
    end if;
    v_renewal := true;
    v_start := v_cur.current_period_end;
  elsif v_active and v_cur_rank >= v_rank then
    return jsonb_build_object('ok', false, 'reason', 'already_on_plan', 'period_end', v_cur.current_period_end);
  else
    v_start := now();
  end if;
  v_end := v_start + case p_interval when 'yearly' then interval '1 year' else interval '1 month' end;

  perform public.ensure_coin_wallet(p_user);
  select * into v_bal from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  v_avail := v_bal.balance_cents - v_bal.pending_cents;
  if v_avail < p_cents then return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available', v_avail, 'needed', p_cents); end if;

  v_ref := 'coin-plan:' || p_target || ':' || p_plan || ':' || p_user::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents - p_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_user, 'frenz_coin', 'purchase', 'settled', -p_cents, v_after, 'USD', v_ref,
          left(coalesce(p_label, p_plan) || case when p_source = 'auto' then ' (renewed)' else '' end, 200), 0,
          jsonb_build_object('purpose', p_target, 'plan', p_plan, 'interval', p_interval, 'period_start', v_start, 'period_end', v_end, 'renewal', v_renewal, 'source', p_source))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);

  if p_target = 'ai_plan' then
    insert into public.ai_subscriptions (user_id, plan, status, provider, last_reference, current_period_start, current_period_end, cancel_at_period_end, activated_at, updated_at)
    values (p_user, p_plan, 'active', 'wallet', v_ref, v_start, v_end, true, now(), now())
    on conflict (user_id) do update set plan = excluded.plan, status = 'active', provider = 'wallet', last_reference = excluded.last_reference,
      current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end, cancel_at_period_end = true,
      subscription_ref = null, email_token = null, activated_at = coalesce(public.ai_subscriptions.activated_at, now()), canceled_at = null, updated_at = now();
  else
    insert into public.subscriptions (user_id, plan, status, provider, current_period_end, cancel_at_period_end, last_reference, subscription_ref, plan_code, email_token, updated_at)
    values (p_user, p_plan::public.billing_plan, 'active'::public.subscription_status, 'wallet', v_end, true, v_ref, null, null, null, now())
    on conflict (user_id) do update set plan = excluded.plan, status = 'active'::public.subscription_status, provider = 'wallet', current_period_end = excluded.current_period_end,
      cancel_at_period_end = true, last_reference = excluded.last_reference, subscription_ref = null, plan_code = null, email_token = null, updated_at = now();
    update public.profiles set role = 'pro' where id = p_user and role is distinct from 'admin';
  end if;

  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('coin_plan_purchase', p_target, p_user::text, v_ref,
          jsonb_build_object('plan', p_plan, 'cents', p_cents, 'interval', p_interval, 'period_start', v_start, 'period_end', v_end, 'renewal', v_renewal, 'source', p_source, 'ledger_id', v_ledger, 'balance_after', v_after));
  return jsonb_build_object('ok', true, 'reference', v_ref, 'period_end', v_end, 'renewal', v_renewal, 'balance', v_after);
end;
$$;

-- Close wallet plans past their end. Each row is re-checked under its lock: a renewal committed first wins.
create or replace function public.expire_wallet_plans(p_limit integer default 200) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n   integer := 0;
  v_ai  integer := 0;
  v_row record;
begin
  for v_row in select user_id from public.subscriptions where provider = 'wallet' and status in ('active', 'trialing') and current_period_end <= now() limit greatest(1, least(1000, coalesce(p_limit, 200))) loop
    update public.subscriptions set status = 'canceled'::public.subscription_status, updated_at = now()
     where user_id = v_row.user_id and provider = 'wallet' and status in ('active', 'trialing') and current_period_end <= now();
    if found then
      update public.profiles set role = 'user' where id = v_row.user_id and role = 'pro';
      v_n := v_n + 1;
    end if;
  end loop;
  update public.ai_subscriptions set status = 'canceled', canceled_at = now(), updated_at = now()
   where provider = 'wallet' and status in ('active', 'trialing') and current_period_end <= now();
  get diagnostics v_ai = row_count;
  return v_n + v_ai;
end;
$$;

revoke all on function public.buy_plan_with_coins(uuid, text, text, bigint, text, text, text, integer) from public, anon, authenticated;
revoke all on function public.expire_wallet_plans(integer) from public, anon, authenticated;
grant execute on function public.buy_plan_with_coins(uuid, text, text, bigint, text, text, text, integer) to service_role;
grant execute on function public.expire_wallet_plans(integer) to service_role;
