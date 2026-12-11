-- ═══════════════════════════════════════════════════════════════════════════
--  0346 — Korapay, the payment rail for members in Africa (2026-12-11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "integrate korapay for payment for only africa users … turn off paystack … rest of the world should use
-- crypto payment alone through wallet". Paystack and Flutterwave stop taking NEW payments in the code. Their rows
-- stay exactly as they are (financial history, and attempts still open must settle).
--
-- Korapay is recorded like the other rails, so every provider column must accept it:
--   · ai_topup_attempts (AI credit top-ups, AI / site plan months, coin deposits)
--   · payment_provider_events (the webhook log)
--   · ad_campaigns.payment_method
--   · verification_purchases
--   · wallet_topup_reversals, coin_deposits, coin_deposit_reversals
-- and the functions that name their providers (begin_coin_deposit, reverse_coin_deposit, the top-up reversal) accept it
-- too. Their bodies are NOT copied here: the provider list inside the live definition is rewritten in place, so
-- nothing else in them can drift. A function already rewritten is left alone (safe to run twice).
--
-- No semicolon inside any quoted string or comment. Plain DDL first, dollar-quoted block last.

alter table public.ai_topup_attempts drop constraint if exists ai_topup_attempts_provider_chk;
alter table public.ai_topup_attempts add constraint ai_topup_attempts_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'crypto', 'korapay')) not valid;

alter table public.payment_provider_events drop constraint if exists payment_provider_events_provider_chk;
alter table public.payment_provider_events add constraint payment_provider_events_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'korapay')) not valid;

alter table public.ad_campaigns drop constraint if exists ad_campaigns_method_chk;
alter table public.ad_campaigns add constraint ad_campaigns_method_chk check (payment_method is null or payment_method in ('credits', 'paystack', 'flutterwave', 'bachs', 'trial', 'korapay')) not valid;

alter table public.verification_purchases drop constraint if exists verification_purchases_provider_chk;
alter table public.verification_purchases add constraint verification_purchases_provider_chk check (provider in ('paystack', 'flutterwave', 'korapay')) not valid;

alter table public.wallet_topup_reversals drop constraint if exists wallet_topup_reversals_provider_chk;
alter table public.wallet_topup_reversals add constraint wallet_topup_reversals_provider_chk check (provider in ('paystack', 'flutterwave', 'korapay')) not valid;

alter table public.coin_deposits drop constraint if exists coin_deposits_provider_chk;
alter table public.coin_deposits add constraint coin_deposits_provider_chk check (provider in ('flutterwave', 'paystack', 'crypto', 'korapay')) not valid;

alter table public.coin_deposit_reversals drop constraint if exists coin_deposit_reversals_provider_chk;
alter table public.coin_deposit_reversals add constraint coin_deposit_reversals_provider_chk check (provider in ('flutterwave', 'paystack', 'korapay')) not valid;

comment on column public.ai_topup_attempts.provider is 'Which payment provider took this attempt: korapay (0346, Africa) | crypto (0319) | paystack and flutterwave (no new checkouts since 0346, history and open attempts only) | bachs (removed, history only).';

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in
    select p.oid, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('begin_coin_deposit', 'reverse_coin_deposit', 'reverse_wallet_topup')
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;
    v_new := replace(v_new, 'p_provider not in (''flutterwave'', ''paystack'')', 'p_provider not in (''flutterwave'', ''paystack'', ''korapay'')');
    v_new := replace(v_new, 'p_provider not in (''paystack'', ''flutterwave'')', 'p_provider not in (''paystack'', ''flutterwave'', ''korapay'')');
    if v_new <> v_def then
      execute v_new;
      raise notice '0346: % accepts korapay', r.proname;
    end if;
  end loop;
end
$$;

-- A Korapay plan month is one paid period, exactly like a wallet plan (0321): it never renews, so it is closed at its end
-- and a site plan gives its role back. 0321's expire_wallet_plans, restated with provider korapay beside wallet.
create or replace function public.expire_wallet_plans(p_limit integer default 200) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n   integer := 0;
  v_ai  integer := 0;
  v_row record;
begin
  for v_row in select user_id from public.subscriptions where provider in ('wallet', 'korapay') and status in ('active', 'trialing') and current_period_end <= now() limit greatest(1, least(1000, coalesce(p_limit, 200))) loop
    update public.subscriptions set status = 'canceled'::public.subscription_status, updated_at = now()
     where user_id = v_row.user_id and provider in ('wallet', 'korapay') and status in ('active', 'trialing') and current_period_end <= now();
    if found then
      update public.profiles set role = 'user' where id = v_row.user_id and role = 'pro';
      v_n := v_n + 1;
    end if;
  end loop;
  update public.ai_subscriptions set status = 'canceled', canceled_at = now(), updated_at = now()
   where provider in ('wallet', 'korapay') and status in ('active', 'trialing') and current_period_end <= now();
  get diagnostics v_ai = row_count;
  return v_n + v_ai;
end;
$$;

do $$
begin
  execute 'revoke all on function public.expire_wallet_plans(integer) from public, anon, authenticated';
  execute 'grant execute on function public.expire_wallet_plans(integer) to service_role';
end
$$;
