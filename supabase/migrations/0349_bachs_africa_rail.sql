-- ═══════════════════════════════════════════════════════════════════════════
--  0349 — Bachs replaces Korapay for payments in Africa (2026-12-11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "replace kora with bachs … naira for nigeria users alone … bachs usd checkout for users outside nigeria".
-- Nigeria pays naira, the rest of Africa pays dollars, both on Bachs hosted checkouts. The rest of the world keeps
-- crypto through the wallet. Korapay keeps the PAYOUTS, and its rows stay (history, and open attempts still settle).
--
-- Every provider column that took korapay now also takes bachs (ai_topup_attempts, payment_provider_events and
-- ad_campaigns already did), the provider-naming functions accept it, and a Bachs plan month closes at its end like a
-- Korapay one.
--
-- bachs_checkouts: Bachs can only be asked about a checkout by ITS id (no lookup by our reference), so every checkout's
-- id is written here, against our reference, the moment Bachs answers. Service role only.
--
-- No semicolon inside any quoted string or comment. Plain DDL first, dollar-quoted blocks last.

create table if not exists public.bachs_checkouts (
  reference text primary key,
  checkout_id text not null,
  created_at timestamptz not null default now()
);
alter table public.bachs_checkouts enable row level security;
create index if not exists bachs_checkouts_checkout_idx on public.bachs_checkouts (checkout_id);
comment on table public.bachs_checkouts is 'Our payment reference to the Bachs checkout id (0349): Bachs answers only by checkout id. Service role only.';

alter table public.verification_purchases drop constraint if exists verification_purchases_provider_chk;
alter table public.verification_purchases add constraint verification_purchases_provider_chk check (provider in ('paystack', 'flutterwave', 'korapay', 'wallet', 'bachs')) not valid;

alter table public.wallet_topup_reversals drop constraint if exists wallet_topup_reversals_provider_chk;
alter table public.wallet_topup_reversals add constraint wallet_topup_reversals_provider_chk check (provider in ('paystack', 'flutterwave', 'korapay', 'bachs')) not valid;

alter table public.coin_deposits drop constraint if exists coin_deposits_provider_chk;
alter table public.coin_deposits add constraint coin_deposits_provider_chk check (provider in ('flutterwave', 'paystack', 'crypto', 'korapay', 'bachs')) not valid;

alter table public.coin_deposit_reversals drop constraint if exists coin_deposit_reversals_provider_chk;
alter table public.coin_deposit_reversals add constraint coin_deposit_reversals_provider_chk check (provider in ('flutterwave', 'paystack', 'korapay', 'bachs')) not valid;

comment on column public.ai_topup_attempts.provider is 'Which payment provider took this attempt: bachs (0349, Africa: naira in Nigeria, dollars elsewhere) | crypto (0319) | wallet (0347) | korapay, paystack, flutterwave (no new checkouts, history and open attempts only).';

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
begin
  execute 'revoke all on table public.bachs_checkouts from public, anon, authenticated';
  execute 'grant select, insert, update on table public.bachs_checkouts to service_role';
end
$$;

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
    v_new := replace(v_new, 'p_provider not in (''flutterwave'', ''paystack'', ''korapay'')', 'p_provider not in (''flutterwave'', ''paystack'', ''korapay'', ''bachs'')');
    v_new := replace(v_new, 'p_provider not in (''paystack'', ''flutterwave'', ''korapay'')', 'p_provider not in (''paystack'', ''flutterwave'', ''korapay'', ''bachs'')');
    if v_new <> v_def then
      execute v_new;
      raise notice '0349: % accepts bachs', r.proname;
    end if;
  end loop;
end
$$;

-- A Bachs plan month is one paid period, like a Korapay or wallet month (0346): closed at its end, the role given back.
create or replace function public.expire_wallet_plans(p_limit integer default 200) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n   integer := 0;
  v_ai  integer := 0;
  v_row record;
begin
  for v_row in select user_id from public.subscriptions where provider in ('wallet', 'korapay', 'bachs') and status in ('active', 'trialing') and current_period_end <= now() limit greatest(1, least(1000, coalesce(p_limit, 200))) loop
    update public.subscriptions set status = 'canceled'::public.subscription_status, updated_at = now()
     where user_id = v_row.user_id and provider in ('wallet', 'korapay', 'bachs') and status in ('active', 'trialing') and current_period_end <= now();
    if found then
      update public.profiles set role = 'user' where id = v_row.user_id and role = 'pro';
      v_n := v_n + 1;
    end if;
  end loop;
  update public.ai_subscriptions set status = 'canceled', canceled_at = now(), updated_at = now()
   where provider in ('wallet', 'korapay', 'bachs') and status in ('active', 'trialing') and current_period_end <= now();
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
