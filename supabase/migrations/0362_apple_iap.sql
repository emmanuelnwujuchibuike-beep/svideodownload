-- ═══════════════════════════════════════════════════════════════════════════
--  0362 — Frenz Financial Ecosystem 2.0: Apple-bought Frenz Coin is restricted, Exclusive never from coin
--  (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner's rules (Financial Ecosystem 2.0 brief):
--   "Apple-funded Frenz Coin cannot be withdrawn, cashed out or transferred into withdrawable funds."
--   "Preserve existing eligible withdrawal functionality rather than deleting it globally."
--   "Exclusive Sub must not use Frenz Coin. Never allow cross-ledger transfers."
--   "Apple IAP purchases must be product-specific ... Do not allow unrestricted Apple-funded wallet balances."
-- lib/sdk/payments.ts holds the same rules for the apps and the website. This migration makes the database hold them
-- whatever any code path does.
--
--   apple_iap_transactions        one row per App Store transaction the SERVER verified (a StoreKit 2 signed
--                                 transaction whose certificate chain is Apple's — lib/apple/jws.ts). transaction_id is
--                                 the primary key: a purchase, a restore and an App Store notification arriving together
--                                 grant it once.
--   ai_product_balances.apple_restricted_cents
--                                 on the frenz_coin row: the coins bought through Apple. They pay for things used inside
--                                 Frenz (AI, plans, ads, gifts, the blue tick). They never pay for Marketplace goods
--                                 (used outside the app), are never sent to anyone, never converted to Gift Coin and
--                                 never withdrawn. They are spent LAST. Web-funded coins keep every existing use,
--                                 withdrawals included.
--   coin_apple_settle             a DEFERRED constraint trigger: at commit, if the Apple part no longer fits in the
--                                 available coins, either this transaction spent Apple coins on something they may not
--                                 pay for (refused, everything rolls back) or on something they may (the Apple part is
--                                 lowered to what is left). Deferred because the coin functions write balance and ledger
--                                 in different orders (0279, 0290, 0358).
--   coin_ledger_policy_guard      no Exclusive subscription paid in coins (0320's path is closed).
--   grant_apple_coins()           credit + Apple part + mark granted, one transaction.
--   revoke_apple_coins()          an Apple refund or revocation: takes back what is left of that purchase, never more
--                                 than the Apple part or the available coins, never below zero.
--   payment_provider_events       gains 'apple' (App Store Server Notifications, one row per notificationUUID).
--
-- Existing balances are unchanged: apple_restricted_cents starts at 0 everywhere, so every existing coin stays exactly as
-- usable and withdrawable as before. Exclusive subscriptions already paid in coins run to their end.
-- Re-runnable. No semicolon inside any quoted string. Plain DDL first, every dollar-quoted block last.

create table if not exists public.apple_iap_transactions (
  transaction_id           text primary key,
  original_transaction_id  text not null,
  user_id                  uuid not null references auth.users (id) on delete cascade,
  product_id               text not null,
  kind                     text not null,
  environment              text not null,
  app_account_token        uuid,
  quantity                 integer not null default 1,
  coin_cents               bigint,
  plan                     text,
  purchase_date            timestamptz,
  expires_date             timestamptz,
  status                   text not null default 'verified',
  refusal                  text,
  revocation_date          timestamptz,
  revocation_reason        integer,
  revoked_cents            bigint not null default 0,
  payload_sha256           text not null,
  created_at               timestamptz not null default now(),
  granted_at               timestamptz,
  revoked_at               timestamptz,
  updated_at               timestamptz not null default now()
);

alter table public.apple_iap_transactions drop constraint if exists apple_iap_transactions_kind_chk;
alter table public.apple_iap_transactions add constraint apple_iap_transactions_kind_chk check (kind in ('coin_pack', 'ai_plan'));
alter table public.apple_iap_transactions drop constraint if exists apple_iap_transactions_status_chk;
alter table public.apple_iap_transactions add constraint apple_iap_transactions_status_chk check (status in ('verified', 'granted', 'revoked', 'refused'));
alter table public.apple_iap_transactions drop constraint if exists apple_iap_transactions_env_chk;
alter table public.apple_iap_transactions add constraint apple_iap_transactions_env_chk check (environment in ('Production', 'Sandbox'));
alter table public.apple_iap_transactions drop constraint if exists apple_iap_transactions_amounts_chk;
alter table public.apple_iap_transactions add constraint apple_iap_transactions_amounts_chk check ((coin_cents is null or coin_cents > 0) and revoked_cents >= 0 and quantity between 1 and 10 and (kind <> 'coin_pack' or coin_cents is not null));

create index if not exists apple_iap_transactions_user_idx on public.apple_iap_transactions (user_id, created_at desc);
create index if not exists apple_iap_transactions_original_idx on public.apple_iap_transactions (original_transaction_id);
create index if not exists apple_iap_transactions_owed_idx on public.apple_iap_transactions (created_at) where status = 'verified';

alter table public.apple_iap_transactions enable row level security;
revoke all on table public.apple_iap_transactions from public, anon, authenticated;
grant all on table public.apple_iap_transactions to service_role;

comment on table public.apple_iap_transactions is 'App Store transactions verified on the server (0362). verified = proven, grant owed. granted = delivered. revoked = Apple refunded or revoked it. refused = proven but not grantable (another account, an unknown product, a second plan). Service role only. Apple ids, never card data.';

alter table public.ai_product_balances add column if not exists apple_restricted_cents bigint not null default 0;
alter table public.ai_product_balances drop constraint if exists ai_product_balances_apple_chk;
alter table public.ai_product_balances add constraint ai_product_balances_apple_chk check (apple_restricted_cents >= 0 and (product = 'frenz_coin' or apple_restricted_cents = 0));
comment on column public.ai_product_balances.apple_restricted_cents is 'Frenz Coin bought through Apple (0362): pays only for things used inside Frenz, never Marketplace goods, never sent, converted or withdrawn. Spent last. Reconciled at commit by coin_apple_settle.';

alter table public.payment_provider_events drop constraint if exists payment_provider_events_provider_chk;
alter table public.payment_provider_events add constraint payment_provider_events_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'korapay', 'apple')) not valid;

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

-- The coin movements Apple-bought coins may never pay for: sending, converting, withdrawing, Marketplace goods (the
-- digital-code store, 0351, and airtime / data / bill top-ups, 0358 — all used outside the app).
create or replace function public.coin_debit_apple_restricted(p_kind text, p_metadata jsonb) returns boolean
language sql immutable as $$
  select p_kind in ('transfer_out', 'transfer_fee', 'conversion_out', 'conversion_fee', 'withdrawal')
      or (p_kind = 'purchase' and coalesce(p_metadata ->> 'purpose', '') in ('store', 'topup'))
$$;

create or replace function public.coin_apple_settle() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_bal  bigint;
  v_pend bigint;
  v_ap   bigint;
begin
  select balance_cents, pending_cents, apple_restricted_cents into v_bal, v_pend, v_ap
    from public.ai_product_balances where user_id = new.user_id and product = 'frenz_coin';
  if v_ap is null or v_ap <= 0 or v_ap <= v_bal - v_pend then
    return null;
  end if;
  -- the Apple part no longer fits: THIS transaction spent some of it (now() is the transaction's start time, so these
  -- are its own ledger rows). On a restricted kind that is refused outright.
  if exists (select 1 from public.ai_product_ledger
              where user_id = new.user_id and product = 'frenz_coin' and created_at = now() and delta_cents < 0
                and public.coin_debit_apple_restricted(kind, metadata)) then
    raise exception 'apple_restricted_coins' using errcode = 'P0001', hint = 'Frenz Coin bought on iPhone pays only for things used inside Frenz';
  end if;
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set apple_restricted_cents = greatest(balance_cents - pending_cents, 0), updated_at = now()
   where user_id = new.user_id and product = 'frenz_coin';
  perform set_config('frenz.coin_writer', 'off', true);
  return null;
end;
$$;

-- No Exclusive subscription paid in coins ("Never convert Frenz Coin into Exclusive Sub balance"). Rows already written
-- are untouched. Coin withdrawals are PRESERVED (Ecosystem 2.0, Phase 4): coin_apple_settle keeps Apple coins out of them.
create or replace function public.coin_ledger_policy_guard() returns trigger
language plpgsql as $$
begin
  if new.product <> 'frenz_coin' then
    return new;
  end if;
  if new.kind = 'purchase' and (coalesce(new.metadata, '{}'::jsonb) ? 'creator_id' or coalesce(new.note, '') like 'Exclusive subscription%') then
    raise exception 'exclusive_not_from_frenz_coin' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.grant_apple_coins(p_transaction_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tx     public.apple_iap_transactions%rowtype;
  v_amount bigint;
  v_after  bigint;
begin
  select * into v_tx from public.apple_iap_transactions where transaction_id = p_transaction_id for update;
  if v_tx.transaction_id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if v_tx.status = 'granted' then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_tx.status <> 'verified' then return jsonb_build_object('ok', false, 'reason', v_tx.status); end if;
  if v_tx.kind <> 'coin_pack' or coalesce(v_tx.coin_cents, 0) <= 0 then return jsonb_build_object('ok', false, 'reason', 'not_coins'); end if;
  v_amount := v_tx.coin_cents * v_tx.quantity;
  perform set_config('frenz.coin_writer', 'on', true);
  insert into public.ai_product_balances (user_id, product, balance_cents, currency) values (v_tx.user_id, 'frenz_coin', 0, 'USD') on conflict (user_id, product) do nothing;
  perform 1 from public.ai_product_balances where user_id = v_tx.user_id and product = 'frenz_coin' for update;
  update public.ai_product_balances
     set balance_cents = balance_cents + v_amount, apple_restricted_cents = apple_restricted_cents + v_amount, updated_at = now()
   where user_id = v_tx.user_id and product = 'frenz_coin'
  returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (v_tx.user_id, 'frenz_coin', 'deposit', 'settled', v_amount, v_after, 'USD', 'apple_' || v_tx.transaction_id, 'Frenz Coin bought on iPhone', 0,
          jsonb_build_object('source', 'apple_iap', 'product_id', v_tx.product_id, 'transaction_id', v_tx.transaction_id, 'environment', v_tx.environment));
  perform set_config('frenz.coin_writer', 'off', true);
  update public.apple_iap_transactions set status = 'granted', granted_at = now(), updated_at = now() where transaction_id = p_transaction_id;
  return jsonb_build_object('ok', true, 'already', false, 'balance', v_after, 'amount', v_amount);
end;
$$;

create or replace function public.revoke_apple_coins(p_transaction_id text, p_revocation_date timestamptz, p_reason integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_tx    public.apple_iap_transactions%rowtype;
  v_bal   bigint;
  v_pend  bigint;
  v_ap    bigint;
  v_want  bigint;
  v_take  bigint := 0;
begin
  select * into v_tx from public.apple_iap_transactions where transaction_id = p_transaction_id for update;
  if v_tx.transaction_id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if v_tx.status = 'revoked' then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_tx.status = 'granted' and v_tx.kind = 'coin_pack' then
    select balance_cents, pending_cents, apple_restricted_cents into v_bal, v_pend, v_ap
      from public.ai_product_balances where user_id = v_tx.user_id and product = 'frenz_coin' for update;
    v_want := v_tx.coin_cents * v_tx.quantity;
    -- what is left of the Apple part: coins already spent on AI or ads stay spent, nothing else is ever taken
    v_take := greatest(least(v_want, coalesce(v_ap, 0), coalesce(v_bal, 0) - coalesce(v_pend, 0)), 0);
    if v_take > 0 then
      perform set_config('frenz.coin_writer', 'on', true);
      update public.ai_product_balances
         set balance_cents = balance_cents - v_take, apple_restricted_cents = apple_restricted_cents - v_take, updated_at = now()
       where user_id = v_tx.user_id and product = 'frenz_coin';
      insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
      values (v_tx.user_id, 'frenz_coin', 'reversal', 'settled', -v_take, v_bal - v_take, 'USD', 'apple_refund_' || v_tx.transaction_id, 'Apple refunded an iPhone purchase', 0,
              jsonb_build_object('source', 'apple_iap', 'transaction_id', v_tx.transaction_id, 'wanted', v_want, 'reason', p_reason));
      perform set_config('frenz.coin_writer', 'off', true);
    end if;
  end if;
  update public.apple_iap_transactions set status = 'revoked', revocation_date = p_revocation_date, revocation_reason = p_reason, revoked_cents = v_take, revoked_at = now(), updated_at = now()
   where transaction_id = p_transaction_id;
  return jsonb_build_object('ok', true, 'taken', v_take, 'wanted', coalesce(v_want, 0));
end;
$$;

do $$
begin
  execute 'drop trigger if exists coin_apple_settle on public.ai_product_balances';
  execute 'create constraint trigger coin_apple_settle after insert or update on public.ai_product_balances deferrable initially deferred for each row when (new.product = ''frenz_coin'' and new.apple_restricted_cents > 0) execute function public.coin_apple_settle()';
  execute 'drop trigger if exists ai_product_ledger_coin_policy on public.ai_product_ledger';
  execute 'create trigger ai_product_ledger_coin_policy before insert on public.ai_product_ledger for each row execute function public.coin_ledger_policy_guard()';
  execute 'revoke all on function public.grant_apple_coins(text) from public, anon, authenticated';
  execute 'revoke all on function public.revoke_apple_coins(text, timestamptz, integer) from public, anon, authenticated';
  execute 'revoke all on function public.coin_apple_settle() from public, anon, authenticated';
  execute 'grant execute on function public.grant_apple_coins(text) to service_role';
  execute 'grant execute on function public.revoke_apple_coins(text, timestamptz, integer) to service_role';
end $$;
