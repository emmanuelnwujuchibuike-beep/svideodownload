-- ═══════════════════════════════════════════════════════════════════════════
--  0362 — Frenz Financial Ecosystem 2.0: restricted Frenz Coin (Apple-bought, promotional), Exclusive never from coin
--  (2026-12-19)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner's rules (Financial Ecosystem 2.0 brief, and the owner's answers of 2026-12-19, docs/FINANCIAL_ECOSYSTEM_2.md §7):
--   "Apple-funded Frenz Coin cannot be withdrawn, cashed out or transferred into withdrawable funds."
--   "Preserve existing eligible withdrawal functionality rather than deleting it globally."
--   "Exclusive Sub must not use Frenz Coin. Never allow cross-ledger transfers."
--   Q1  on iPhone, things bought inside the app are paid ONLY from coins bought through Apple (and promotional coins).
--   Q3  promotional coins never expire, are never withdrawn or sent, and pay only for things used inside Frenz.
--   Q4  Apple-bought coins may pay for digital gift cards (Netflix, YouTube, gaming codes) — never airtime, data, bills or
--       physical goods.
-- lib/sdk/payments.ts holds the same rules for the apps and the website. This migration makes the database hold them
-- whatever any code path does.
--
-- The coin balance stays ONE number (balance_cents). Two restricted parts of it are tracked beside it:
--   apple_restricted_cents   coins bought through Apple.
--   promo_cents              promotional coins Frenz gave away (grant_promo_coins).
-- Web-funded coins = the rest, and keep every existing use, withdrawals included.
--
--   apple_iap_transactions        one row per App Store transaction the SERVER verified (a StoreKit 2 signed
--                                 transaction whose certificate chain is Apple's — lib/apple/jws.ts). transaction_id is
--                                 the primary key: a purchase, a restore and an App Store notification arriving together
--                                 grant it once.
--   coin_debit_restricted()       what each restricted part may NOT pay for: sending, converting to Gift Coin,
--                                 withdrawing, top-ups (airtime / data / bills, 0358); promotional coins also never pay
--                                 for Marketplace codes, Apple coins only for codes classed digital_voucher (Q4).
--   store_products.ios_class      digital_voucher | telecom | physical | review (default). Only digital_voucher may be
--                                 paid with Apple coins. The ledger guard stamps it on the purchase row from the table.
--   coin_ledger_policy_guard      before each coin ledger row:
--                                   • no Exclusive subscription paid in coins;
--                                   • a store row gets its product's ios_class;
--                                   • an iPhone spend (frenz.coin_funding = 'apple', set only by the *_ios wrappers)
--                                     is taken from promotional then Apple coins, never web coins, and refused if they
--                                     don't cover it;
--                                   • a refund of a purchase gives back the restricted part it was paid with, so a
--                                     refunded order never turns Apple or promotional coins into withdrawable ones.
--   coin_apple_settle             a DEFERRED constraint trigger: at commit, if the restricted parts no longer fit in the
--                                 available coins, this transaction spent some of them. On something a part may not pay
--                                 for, everything rolls back. Otherwise the parts are lowered (promotional first, then
--                                 Apple — restricted coins are spent LAST) and the amount is recorded against the
--                                 purchase. Deferred because the coin functions write balance and ledger in different
--                                 orders (0279, 0290, 0358).
--   coin_restricted_spends        which purchase used how much of each restricted part (for refunds and the admin).
--   grant_apple_coins()           credit + Apple part + mark granted, one transaction.
--   revoke_apple_coins()          an Apple refund or revocation: takes back what is left of that purchase, never more
--                                 than the Apple part or the available coins, never below zero.
--   grant_promo_coins()           a promotional grant with its source and reference, once per reference.
--   pay_with_coins_ios()          pay_with_coins / buy_plan_with_coins for a purchase made in the iPhone app (Q1).
--   buy_plan_with_coins_ios()
--   store_reserve_order_ios()     the same for a digital gift card bought in the iPhone app (Q4).
--   coin_finance_summary()        the admin's Frenz Coin finance overview (read-only).
--   payment_provider_events       gains 'apple' (App Store Server Notifications, one row per notificationUUID).
--
-- Existing balances are unchanged: both restricted parts start at 0 everywhere, so every existing coin stays exactly as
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
alter table public.ai_product_balances add column if not exists promo_cents bigint not null default 0;
alter table public.ai_product_balances drop constraint if exists ai_product_balances_apple_chk;
alter table public.ai_product_balances add constraint ai_product_balances_apple_chk check (apple_restricted_cents >= 0 and promo_cents >= 0 and (product = 'frenz_coin' or (apple_restricted_cents = 0 and promo_cents = 0)));
comment on column public.ai_product_balances.apple_restricted_cents is 'Frenz Coin bought through Apple (0362): pays for things used inside Frenz and digital gift cards, never top-ups or physical goods, never sent, converted or withdrawn. The only coins an iPhone purchase draws (with promo_cents). Reconciled at commit by coin_apple_settle.';
comment on column public.ai_product_balances.promo_cents is 'Promotional Frenz Coin (0362): never expires, pays only for things used inside Frenz, never Marketplace goods, never sent, converted or withdrawn. Spent before Apple coins, after web coins.';

create table if not exists public.coin_restricted_spends (
  id                   bigserial primary key,
  user_id              uuid not null references auth.users (id) on delete cascade,
  reference            text not null,
  kind                 text not null,
  purpose              text,
  funding              text not null default 'settle',
  apple_cents          bigint not null default 0,
  promo_cents          bigint not null default 0,
  restored_apple_cents bigint not null default 0,
  restored_promo_cents bigint not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
alter table public.coin_restricted_spends drop constraint if exists coin_restricted_spends_amounts_chk;
alter table public.coin_restricted_spends add constraint coin_restricted_spends_amounts_chk check (apple_cents >= 0 and promo_cents >= 0 and restored_apple_cents between 0 and apple_cents and restored_promo_cents between 0 and promo_cents and apple_cents + promo_cents > 0);
alter table public.coin_restricted_spends drop constraint if exists coin_restricted_spends_funding_chk;
alter table public.coin_restricted_spends add constraint coin_restricted_spends_funding_chk check (funding in ('settle', 'ios'));
create index if not exists coin_restricted_spends_ref_idx on public.coin_restricted_spends (user_id, reference);
alter table public.coin_restricted_spends enable row level security;
revoke all on table public.coin_restricted_spends from public, anon, authenticated;
grant all on table public.coin_restricted_spends to service_role;
comment on table public.coin_restricted_spends is 'Which coin purchase used how much Apple-bought and promotional coin (0362). funding ios = an iPhone purchase (Q1), settle = spent last after web coins ran out. A refund of that purchase restores the parts (restored_*). Service role only.';

alter table if exists public.store_products add column if not exists ios_class text not null default 'review';
alter table if exists public.store_products drop constraint if exists store_products_ios_class_chk;
alter table if exists public.store_products add constraint store_products_ios_class_chk check (ios_class in ('digital_voucher', 'telecom', 'physical', 'review'));
comment on column public.store_products.ios_class is 'How the iPhone app may sell it (0362, Q4): digital_voucher = a code redeemed in a digital service, Apple-bought coins may pay. telecom, physical = never Apple coins. review = not classified yet, treated as not allowed.';

alter table public.payment_provider_events drop constraint if exists payment_provider_events_provider_chk;
alter table public.payment_provider_events add constraint payment_provider_events_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'korapay', 'apple')) not valid;

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

-- What a restricted part ('apple' or 'promo') may NEVER pay for. Sending, converting and withdrawing: neither. Top-ups
-- (airtime, data, bills): neither. Marketplace codes: promotional coins never, Apple coins only a digital_voucher (Q4).
create or replace function public.coin_debit_restricted(p_kind text, p_metadata jsonb, p_class text) returns boolean
language sql immutable as $$
  select p_kind in ('transfer_out', 'transfer_fee', 'conversion_out', 'conversion_fee', 'withdrawal')
      or (p_kind = 'purchase' and coalesce(p_metadata ->> 'purpose', '') = 'topup')
      or (p_kind = 'purchase' and coalesce(p_metadata ->> 'purpose', '') = 'store'
          and (p_class <> 'apple' or coalesce(p_metadata ->> 'ios_class', '') <> 'digital_voucher'))
$$;

-- Kept for anything that asked the old question: may Apple coins pay this?
create or replace function public.coin_debit_apple_restricted(p_kind text, p_metadata jsonb) returns boolean
language sql immutable as $$
  select public.coin_debit_restricted(p_kind, p_metadata, 'apple')
$$;

create or replace function public.coin_apple_settle() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_bal      bigint;
  v_pend     bigint;
  v_ap       bigint;
  v_pr       bigint;
  v_over     bigint;
  v_take_pr  bigint := 0;
  v_take_ap  bigint := 0;
  v_ap_ok    boolean;
  v_pr_ok    boolean;
  v_row      record;
begin
  select balance_cents, pending_cents, apple_restricted_cents, promo_cents into v_bal, v_pend, v_ap, v_pr
    from public.ai_product_balances where user_id = new.user_id and product = 'frenz_coin';
  if v_ap is null or v_ap + v_pr <= 0 or v_ap + v_pr <= v_bal - v_pend then
    return null;
  end if;
  v_over := v_ap + v_pr - greatest(v_bal - v_pend, 0);
  -- the restricted parts no longer fit: THIS transaction spent some of them (now() is the transaction's start time, so
  -- these are its own ledger rows). A part may only be lowered if every debit of this transaction is something it may pay.
  select not coalesce(bool_or(public.coin_debit_restricted(kind, metadata, 'apple')), false),
         not coalesce(bool_or(public.coin_debit_restricted(kind, metadata, 'promo')), false)
    into v_ap_ok, v_pr_ok
    from public.ai_product_ledger
   where user_id = new.user_id and product = 'frenz_coin' and created_at = now() and delta_cents < 0;
  if v_pr_ok then v_take_pr := least(v_pr, v_over); end if;
  if v_ap_ok then v_take_ap := least(v_ap, v_over - v_take_pr); end if;
  if v_take_pr + v_take_ap < v_over then
    if v_ap > 0 and not v_ap_ok then
      raise exception 'apple_restricted_coins' using errcode = 'P0001', hint = 'Frenz Coin bought on iPhone pays only for things used inside Frenz and digital gift cards';
    end if;
    raise exception 'promo_restricted_coins' using errcode = 'P0001', hint = 'Promotional Frenz Coin pays only for things used inside Frenz';
  end if;
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances
     set promo_cents = promo_cents - v_take_pr, apple_restricted_cents = apple_restricted_cents - v_take_ap, updated_at = now()
   where user_id = new.user_id and product = 'frenz_coin';
  perform set_config('frenz.coin_writer', 'off', true);
  -- recorded against this transaction's latest debit (one purchase per transaction), so a refund can give it back
  select reference, kind, metadata ->> 'purpose' as purpose into v_row
    from public.ai_product_ledger
   where user_id = new.user_id and product = 'frenz_coin' and created_at = now() and delta_cents < 0
   order by delta_cents asc limit 1;
  if v_row.reference is not null then
    insert into public.coin_restricted_spends (user_id, reference, kind, purpose, funding, apple_cents, promo_cents)
    values (new.user_id, v_row.reference, v_row.kind, v_row.purpose, 'settle', v_take_ap, v_take_pr);
  end if;
  return null;
end;
$$;

create or replace function public.coin_ledger_policy_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_class   text;
  v_prev    text;
  v_need    bigint;
  v_ap      bigint;
  v_pr      bigint;
  v_take_pr bigint;
  v_take_ap bigint;
  v_back    bigint;
  v_back_pr bigint;
  v_back_ap bigint;
  v_s       record;
begin
  if new.product <> 'frenz_coin' then
    return new;
  end if;
  -- no Exclusive subscription paid in coins ("Never convert Frenz Coin into Exclusive Sub balance")
  if new.kind = 'purchase' and (coalesce(new.metadata, '{}'::jsonb) ? 'creator_id' or coalesce(new.note, '') like 'Exclusive subscription%') then
    raise exception 'exclusive_not_from_frenz_coin' using errcode = 'P0001';
  end if;
  -- a Marketplace code carries its product's iPhone class, from the catalogue (never from the caller)
  if new.kind = 'purchase' and coalesce(new.metadata ->> 'purpose', '') = 'store' then
    v_class := null;
    if coalesce(new.metadata ->> 'product', '') ~ '^[0-9a-fA-F-]{36}$' then
      select ios_class into v_class from public.store_products where id = (new.metadata ->> 'product')::uuid;
    end if;
    new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('ios_class', coalesce(v_class, 'review'));
  end if;

  v_prev := coalesce(current_setting('frenz.coin_writer', true), 'off');

  -- an iPhone purchase (Q1): paid from promotional, then Apple-bought coins, never web-funded ones
  if new.delta_cents < 0 and coalesce(current_setting('frenz.coin_funding', true), '') = 'apple' then
    if new.kind <> 'purchase' or public.coin_debit_restricted(new.kind, new.metadata, 'apple') then
      raise exception 'apple_restricted_coins' using errcode = 'P0001', hint = 'Frenz Coin bought on iPhone pays only for things used inside Frenz and digital gift cards';
    end if;
    v_need := -new.delta_cents;
    select apple_restricted_cents, promo_cents into v_ap, v_pr from public.ai_product_balances where user_id = new.user_id and product = 'frenz_coin' for update;
    if public.coin_debit_restricted(new.kind, new.metadata, 'promo') then v_pr := 0; end if;
    if coalesce(v_ap, 0) + coalesce(v_pr, 0) < v_need then
      raise exception 'apple_coins_insufficient' using errcode = 'P0001', hint = 'Buy Frenz Coin in the app to pay for this on iPhone';
    end if;
    v_take_pr := least(coalesce(v_pr, 0), v_need);
    v_take_ap := v_need - v_take_pr;
    perform set_config('frenz.coin_writer', 'on', true);
    update public.ai_product_balances
       set promo_cents = promo_cents - v_take_pr, apple_restricted_cents = apple_restricted_cents - v_take_ap, updated_at = now()
     where user_id = new.user_id and product = 'frenz_coin';
    perform set_config('frenz.coin_writer', v_prev, true);
    insert into public.coin_restricted_spends (user_id, reference, kind, purpose, funding, apple_cents, promo_cents)
    values (new.user_id, new.reference, new.kind, new.metadata ->> 'purpose', 'ios', v_take_ap, v_take_pr);
    new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('funding', 'apple_iap', 'apple_cents', v_take_ap, 'promo_cents', v_take_pr);
    return new;
  end if;

  -- a refund of a purchase gives back the restricted part it was paid with (never more than the refund)
  if new.kind = 'refund' and new.delta_cents > 0 and new.reference is not null then
    v_back := new.delta_cents;
    v_back_pr := 0;
    v_back_ap := 0;
    for v_s in select id, apple_cents - restored_apple_cents as ap, promo_cents - restored_promo_cents as pr
                 from public.coin_restricted_spends
                where user_id = new.user_id and reference = new.reference
                  and (apple_cents > restored_apple_cents or promo_cents > restored_promo_cents)
                order by id for update loop
      exit when v_back <= 0;
      v_take_ap := least(v_s.ap, v_back);
      v_take_pr := least(v_s.pr, v_back - v_take_ap);
      update public.coin_restricted_spends
         set restored_apple_cents = restored_apple_cents + v_take_ap, restored_promo_cents = restored_promo_cents + v_take_pr, updated_at = now()
       where id = v_s.id;
      v_back := v_back - v_take_ap - v_take_pr;
      v_back_ap := v_back_ap + v_take_ap;
      v_back_pr := v_back_pr + v_take_pr;
    end loop;
    if v_back_ap + v_back_pr > 0 then
      perform set_config('frenz.coin_writer', 'on', true);
      update public.ai_product_balances
         set apple_restricted_cents = apple_restricted_cents + v_back_ap, promo_cents = promo_cents + v_back_pr, updated_at = now()
       where user_id = new.user_id and product = 'frenz_coin';
      perform set_config('frenz.coin_writer', v_prev, true);
      new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('apple_cents', v_back_ap, 'promo_cents', v_back_pr);
    end if;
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
    -- what is left of the Apple part: coins already spent stay spent, nothing else is ever taken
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

-- A promotional grant (Q3): never expires, restricted to things used inside Frenz. Once per reference.
create or replace function public.grant_promo_coins(p_user uuid, p_cents bigint, p_source text, p_reference text, p_note text, p_actor uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_ref   text;
  v_after bigint;
begin
  if p_user is null or p_cents is null or p_cents <= 0 or p_cents > 10000000 or coalesce(p_source, '') !~ '^[a-z0-9_]{2,40}$'
     or p_reference is null or length(p_reference) < 4 or length(p_reference) > 120 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_ref := 'promo_' || p_reference;
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_promo:' || v_ref, 0));
  if exists (select 1 from public.ai_product_ledger where user_id = p_user and product = 'frenz_coin' and reference = v_ref) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  perform public.ensure_coin_wallet(p_user);
  perform 1 from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances
     set balance_cents = balance_cents + p_cents, promo_cents = promo_cents + p_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin'
  returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, actor_admin_id, metadata)
  values (p_user, 'frenz_coin', 'bonus', 'settled', p_cents, v_after, 'USD', v_ref, left(coalesce(p_note, 'Promotional Frenz Coin'), 200), 0, p_actor,
          jsonb_build_object('source', 'promo', 'promo_source', p_source, 'expires', 'never', 'withdrawable', false));
  perform set_config('frenz.coin_writer', 'off', true);
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('coin_promo_grant', 'frenz_coin', p_user::text, v_ref, jsonb_build_object('cents', p_cents, 'source', p_source, 'actor', p_actor, 'balance_after', v_after));
  return jsonb_build_object('ok', true, 'already', false, 'balance', v_after);
end;
$$;

-- An iPhone purchase (Q1): the same coin functions, with the funding marked for this transaction only.
create or replace function public.pay_with_coins_ios(
  p_user uuid, p_purpose text, p_item text, p_cents bigint, p_label text, p_idem text
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('frenz.coin_funding', 'apple', true);
  return public.pay_with_coins(p_user, p_purpose, p_item, p_cents, p_label, p_idem);
end;
$$;

create or replace function public.buy_plan_with_coins_ios(
  p_user uuid, p_target text, p_plan text, p_cents bigint, p_interval text, p_label text, p_renew_window_days integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('frenz.coin_funding', 'apple', true);
  return public.buy_plan_with_coins(p_user, p_target, p_plan, p_cents, p_interval, 'member', p_label, p_renew_window_days);
end;
$$;

-- A digital gift card bought in the iPhone app (Q4): Apple-bought coins only. Physical goods and top-ups bought on
-- iPhone keep the plain path (goods used outside the app, 3.1.3(e)) and never touch Apple coins.
create or replace function public.store_reserve_order_ios(
  p_user uuid, p_product uuid, p_idem text, p_expected_cents bigint, p_country text
) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('frenz.coin_funding', 'apple', true);
  return public.store_reserve_order(p_user, p_product, p_idem, p_expected_cents, p_country);
end;
$$;

-- The Frenz Coin finance overview for the admin (Ecosystem 2.0, Phase 11): issued, deposits by funding source (Apple
-- included), spending by purpose (the admin maps purposes to the five categories, lib/sdk/payments.ts), refunds,
-- withdrawals, and what is outstanding — with the never-withdrawable parts shown separately. Read-only, from the ledger
-- and the balance rows. Exclusive Sub is a separate system and is not in here.
create or replace function public.coin_finance_summary() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'outstanding', (select jsonb_build_object(
        'balance_cents', coalesce(sum(balance_cents), 0),
        'pending_cents', coalesce(sum(pending_cents), 0),
        'held_cents', coalesce(sum(held_cents), 0),
        'apple_cents', coalesce(sum(apple_restricted_cents), 0),
        'promo_cents', coalesce(sum(promo_cents), 0),
        'withdrawable_cents', coalesce(sum(greatest(balance_cents - pending_cents - apple_restricted_cents - promo_cents, 0)), 0),
        'wallets', count(*) filter (where balance_cents <> 0 or held_cents <> 0))
      from public.ai_product_balances where product = 'frenz_coin'),
    'deposits', (select coalesce(jsonb_agg(jsonb_build_object('source', src, 'count', n, 'cents', cents, 'last30_cents', cents30) order by cents desc), '[]'::jsonb)
      from (select coalesce(nullif(metadata ->> 'source', ''), case when metadata ->> 'channel' = 'bank_transfer' then 'bank_transfer' end, nullif(metadata ->> 'provider', ''), 'other') as src,
                   count(*) as n, sum(delta_cents) as cents, coalesce(sum(delta_cents) filter (where created_at >= now() - interval '30 days'), 0) as cents30
              from public.ai_product_ledger
             where product = 'frenz_coin' and kind in ('deposit', 'bonus') and delta_cents > 0 and status <> 'refunded'
             group by 1) d),
    'spending', (select coalesce(jsonb_agg(jsonb_build_object('purpose', g.purpose, 'count', g.n, 'cents', g.cents, 'apple_cents', coalesce(a.apple, 0), 'last30_cents', g.cents30) order by g.cents desc), '[]'::jsonb)
      from (select coalesce(nullif(metadata ->> 'purpose', ''), 'other') as purpose, count(*) as n, -sum(delta_cents) as cents,
                   coalesce(-sum(delta_cents) filter (where created_at >= now() - interval '30 days'), 0) as cents30
              from public.ai_product_ledger
             where product = 'frenz_coin' and kind = 'purchase' and status <> 'refunded'
             group by 1) g
      left join (select coalesce(purpose, 'other') as purpose, sum(apple_cents - restored_apple_cents) as apple
                   from public.coin_restricted_spends group by 1) a on a.purpose = g.purpose),
    'refunds_cents', (select coalesce(sum(delta_cents), 0) from public.ai_product_ledger where product = 'frenz_coin' and kind = 'refund'),
    'reversals_cents', (select coalesce(-sum(delta_cents), 0) from public.ai_product_ledger where product = 'frenz_coin' and kind = 'reversal'),
    'apple_refunds', (select jsonb_build_object('count', count(*), 'revoked_cents', coalesce(sum(revoked_cents), 0)) from public.apple_iap_transactions where status = 'revoked'),
    'withdrawals_cents', (select coalesce(-sum(delta_cents), 0) from public.ai_product_ledger where product = 'frenz_coin' and kind in ('withdrawal', 'withdrawal_reversal')),
    'at', now()
  )
$$;

do $$
begin
  execute 'drop trigger if exists coin_apple_settle on public.ai_product_balances';
  execute 'create constraint trigger coin_apple_settle after insert or update on public.ai_product_balances deferrable initially deferred for each row when (new.product = ''frenz_coin'' and (new.apple_restricted_cents > 0 or new.promo_cents > 0)) execute function public.coin_apple_settle()';
  execute 'drop trigger if exists ai_product_ledger_coin_policy on public.ai_product_ledger';
  execute 'create trigger ai_product_ledger_coin_policy before insert on public.ai_product_ledger for each row execute function public.coin_ledger_policy_guard()';
  execute 'revoke all on function public.grant_apple_coins(text) from public, anon, authenticated';
  execute 'revoke all on function public.revoke_apple_coins(text, timestamptz, integer) from public, anon, authenticated';
  execute 'revoke all on function public.coin_apple_settle() from public, anon, authenticated';
  execute 'revoke all on function public.coin_ledger_policy_guard() from public, anon, authenticated';
  execute 'revoke all on function public.grant_promo_coins(uuid, bigint, text, text, text, uuid) from public, anon, authenticated';
  execute 'revoke all on function public.pay_with_coins_ios(uuid, text, text, bigint, text, text) from public, anon, authenticated';
  execute 'revoke all on function public.buy_plan_with_coins_ios(uuid, text, text, bigint, text, text, integer) from public, anon, authenticated';
  execute 'revoke all on function public.store_reserve_order_ios(uuid, uuid, text, bigint, text) from public, anon, authenticated';
  execute 'grant execute on function public.store_reserve_order_ios(uuid, uuid, text, bigint, text) to service_role';
  execute 'revoke all on function public.coin_finance_summary() from public, anon, authenticated';
  execute 'grant execute on function public.coin_finance_summary() to service_role';
  execute 'grant execute on function public.grant_apple_coins(text) to service_role';
  execute 'grant execute on function public.revoke_apple_coins(text, timestamptz, integer) to service_role';
  execute 'grant execute on function public.grant_promo_coins(uuid, bigint, text, text, text, uuid) to service_role';
  execute 'grant execute on function public.pay_with_coins_ios(uuid, text, text, bigint, text, text) to service_role';
  execute 'grant execute on function public.buy_plan_with_coins_ios(uuid, text, text, bigint, text, text, integer) to service_role';
end $$;
