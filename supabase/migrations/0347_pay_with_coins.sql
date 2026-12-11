-- ═══════════════════════════════════════════════════════════════════════════
--  0347 — pay from the Frenz Coin wallet for AI credits, the blue tick and ads (2026-12-11)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "rest of the world should use crypto payment alone through wallet". A member outside Africa funds the wallet
-- with crypto (0319) and pays from it. Plans (0321 buy_plan_with_coins) and Exclusive (0320 pay_sub_with_coins) could
-- already be paid that way. This adds the rest: AI credits, the paid blue tick and ad campaigns.
--
-- One function takes the coins: pay_with_coins. The price is always the SERVER's (the caller reads it from the pack,
-- the admin's price or the ad quote), never the browser's. The debit and the record of what is owed for it
-- (coin_purchases, status paid) are written in ONE transaction, so coins never leave without a durable record. The
-- app then grants the thing bought, idempotently by the purchase reference, and marks it granted. A grant that failed
-- is retried by the 10-minute reconcile until it lands, never charged twice (the idempotency key is unique).
--
-- `wallet` becomes a provider on the rows the existing grant paths write (ad attempts and campaigns, verification).
--
-- No semicolon inside any quoted string or comment. Plain DDL first, dollar-quoted blocks last.

create table if not exists public.coin_purchases (
  reference   text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  purpose     text not null,
  item_id     text,
  cents       bigint not null,
  label       text,
  idem        text not null,
  status      text not null default 'paid',
  ledger_id   uuid,
  grant_note  text,
  created_at  timestamptz not null default now(),
  granted_at  timestamptz
);

alter table public.coin_purchases drop constraint if exists coin_purchases_purpose_chk;
alter table public.coin_purchases add constraint coin_purchases_purpose_chk check (purpose in ('ai_credits', 'verification', 'ad_campaign'));
alter table public.coin_purchases drop constraint if exists coin_purchases_status_chk;
alter table public.coin_purchases add constraint coin_purchases_status_chk check (status in ('paid', 'granted', 'refunded'));
alter table public.coin_purchases drop constraint if exists coin_purchases_cents_chk;
alter table public.coin_purchases add constraint coin_purchases_cents_chk check (cents > 0);

create unique index if not exists coin_purchases_idem_uidx on public.coin_purchases (user_id, purpose, idem);
create index if not exists coin_purchases_owed_idx on public.coin_purchases (created_at) where status = 'paid';

alter table public.coin_purchases enable row level security;
revoke all on table public.coin_purchases from public, anon, authenticated;

comment on table public.coin_purchases is 'A purchase paid from the Frenz Coin wallet (0347): AI credits, the paid blue tick or an ad campaign. paid = coins taken, the grant is owed. granted = delivered. Written only by pay_with_coins and the grant paths (service role).';

alter table public.ai_topup_attempts drop constraint if exists ai_topup_attempts_provider_chk;
alter table public.ai_topup_attempts add constraint ai_topup_attempts_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'crypto', 'korapay', 'wallet')) not valid;

alter table public.ad_campaigns drop constraint if exists ad_campaigns_method_chk;
alter table public.ad_campaigns add constraint ad_campaigns_method_chk check (payment_method is null or payment_method in ('credits', 'paystack', 'flutterwave', 'bachs', 'trial', 'korapay', 'wallet')) not valid;

alter table public.verification_purchases drop constraint if exists verification_purchases_provider_chk;
alter table public.verification_purchases add constraint verification_purchases_provider_chk check (provider in ('paystack', 'flutterwave', 'korapay', 'wallet')) not valid;

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

create or replace function public.pay_with_coins(
  p_user uuid, p_purpose text, p_item text, p_cents bigint, p_label text, p_idem text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_block  text;
  v_prior  public.coin_purchases%rowtype;
  v_bal    public.ai_product_balances%rowtype;
  v_avail  bigint;
  v_after  bigint;
  v_ledger uuid;
  v_ref    text;
begin
  if p_user is null or p_purpose is null or p_purpose not in ('ai_credits', 'verification', 'ad_campaign')
     or p_cents is null or p_cents <= 0 or p_idem is null or length(p_idem) < 8 or length(p_idem) > 120 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_block := public.coin_wallet_block_reason(p_user);
  if v_block is not null then return jsonb_build_object('ok', false, 'reason', v_block); end if;
  -- one coin purchase of this member at a time (a double tap queues here and finds the first one below)
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_pay:' || p_user::text, 0));

  select * into v_prior from public.coin_purchases where user_id = p_user and purpose = p_purpose and idem = p_idem;
  if found then
    -- the same request again: the first answer, never a second debit. A different price under the same key is refused.
    if v_prior.cents <> p_cents or coalesce(v_prior.item_id, '') <> coalesce(p_item, '') then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'already', true, 'reference', v_prior.reference, 'status', v_prior.status);
  end if;

  perform public.ensure_coin_wallet(p_user);
  select * into v_bal from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  v_avail := v_bal.balance_cents - v_bal.pending_cents;
  if v_avail < p_cents then return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available', v_avail, 'needed', p_cents); end if;

  v_ref := 'coinpay_' || replace(gen_random_uuid()::text, '-', '');
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents - p_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_user, 'frenz_coin', 'purchase', 'settled', -p_cents, v_after, 'USD', v_ref, left(coalesce(p_label, p_purpose), 200), 0,
          jsonb_build_object('purpose', p_purpose, 'item', p_item))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);

  insert into public.coin_purchases (reference, user_id, purpose, item_id, cents, label, idem, status, ledger_id)
  values (v_ref, p_user, p_purpose, p_item, p_cents, left(p_label, 200), p_idem, 'paid', v_ledger);

  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('coin_purchase', p_purpose, p_user::text, v_ref, jsonb_build_object('item', p_item, 'cents', p_cents, 'ledger_id', v_ledger, 'balance_after', v_after));
  return jsonb_build_object('ok', true, 'reference', v_ref, 'balance', v_after);
end;
$$;

do $$
begin
  revoke all on function public.pay_with_coins(uuid, text, text, bigint, text, text) from public, anon, authenticated;
  grant execute on function public.pay_with_coins(uuid, text, text, bigint, text, text) to service_role;
end;
$$;
