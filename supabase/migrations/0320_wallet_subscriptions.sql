-- ═══════════════════════════════════════════════════════════════════════════
--  0320 — Pay subscriptions from the Frenz Coin wallet, renewed automatically (2026-11-03)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-03: "they fund Wallet and subscribe from wallet … renew should be automatically from the wallet if they
-- have enough balance, if they don't it should send them a fail email. Also works for exclusive sub too."
--
-- This migration is the Exclusive (SUB) part and the shared pieces:
--
--   ai_product_ledger kinds      + 'purchase' (coins spent on a subscription, negative, Frenz Coin only)
--   pay_sub_with_coins           ONE transaction: the member's standing, AVAILABLE coins (never pending or held), the
--                                pair lock, "already paid up beyond the renewal window", begin_sub_purchase (provider
--                                'wallet', USD, the server's price + fee), the coin debit, then the EXISTING
--                                settle_sub_purchase — access, the creator's earning, its hold, the affiliate trigger —
--                                exactly as a card payment. Anything refused rolls the whole thing back: no coins move.
--   coin_autorenewals            the member's "renew from my wallet" switch per subscription, and which period end a
--                                failure was already announced for (one email per period, never a stream)
--
-- 1 FC = $1 (US cents), so a coin price IS the dollar price. Service role only; the app checks the session first.
-- Run by hand AFTER 0319 (needs 0277, 0279, 0281, 0293).
-- Order matters for the migration runner: plain DDL first, the dollar-quoted functions last. No semicolon inside any quoted string.

-- ── the ledger kind (0293's lists restated, plus 'purchase') ────────────────
alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_kind_chk;
alter table public.ai_product_ledger add constraint ai_product_ledger_kind_chk
  check (kind in ('recharge', 'processing_charge', 'refund', 'adjustment', 'reversal', 'bonus', 'grant', 'withdrawal', 'withdrawal_reversal', 'transfer_out', 'transfer_in', 'transfer_fee', 'deposit',
                  'conversion_in', 'conversion_out', 'conversion_fee',
                  'gift_sent', 'gift_fee', 'gift_earning', 'gift_earning_reversal', 'gift_refund',
                  'purchase'));
alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_sign_chk;
alter table public.ai_product_ledger add constraint ai_product_ledger_sign_chk check (
  (kind in ('recharge', 'refund', 'bonus', 'grant', 'withdrawal_reversal', 'transfer_in', 'deposit', 'conversion_in', 'gift_earning', 'gift_refund') and delta_cents > 0)
  or (kind in ('processing_charge', 'reversal', 'withdrawal', 'transfer_out', 'transfer_fee', 'conversion_out', 'conversion_fee', 'gift_sent', 'gift_fee', 'gift_earning_reversal', 'purchase') and delta_cents < 0)
  or (kind = 'adjustment' and delta_cents <> 0)
);
alter table public.ai_product_ledger drop constraint if exists ai_product_ledger_purchase_coin_chk;
alter table public.ai_product_ledger add constraint ai_product_ledger_purchase_coin_chk check (kind <> 'purchase' or product = 'frenz_coin');

-- ── renew from the wallet ───────────────────────────────────────────────────
create table if not exists public.coin_autorenewals (
  user_id              uuid not null,
  kind                 text not null,
  target               text not null,
  enabled              boolean not null default true,
  last_renewed_at      timestamptz,
  failure_notified_for timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  primary key (user_id, kind, target),
  constraint coin_autorenewals_kind_chk check (kind in ('sub', 'ai_plan', 'site_plan')),
  constraint coin_autorenewals_target_chk check (length(target) between 1 and 80)
);
create index if not exists coin_autorenewals_on_idx on public.coin_autorenewals (kind) where enabled;
alter table public.coin_autorenewals enable row level security;
revoke all on public.coin_autorenewals from public, anon, authenticated;
grant all on public.coin_autorenewals to service_role;
comment on table public.coin_autorenewals is 'Renew a subscription from the Frenz Coin wallet (0320): one row per member and subscription (kind sub = an Exclusive creator with target = the creator id, or ai_plan / site_plan = the plan). failure_notified_for = the period end a "couldn''t renew" email was already sent for. Service role only.';

-- Pay an Exclusive subscription with coins: one transaction, all or nothing.
create or replace function public.pay_sub_with_coins(
  p_subscriber uuid, p_creator uuid, p_reference text,
  p_price_cents integer, p_fee_cents integer, p_total_cents integer, p_fee_bp integer,
  p_period_days integer, p_hold_days integer, p_months smallint, p_promotion uuid, p_source text, p_renew_window_days integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_block   text;
  v_bal     public.ai_product_balances%rowtype;
  v_avail   bigint;
  v_m       public.creator_memberships%rowtype;
  v_begun   jsonb;
  v_after   bigint;
  v_ledger  uuid;
  v_settled jsonb;
begin
  if p_subscriber is null or p_creator is null or p_subscriber = p_creator
     or coalesce(p_reference, '') !~ '^frenz_sub_fc_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_price_cents is null or p_price_cents <= 0 or p_fee_cents is null or p_fee_cents < 0 or p_total_cents is distinct from p_price_cents + p_fee_cents
     or p_period_days is null or p_period_days <= 0 or p_hold_days is null or p_hold_days < 0 or p_source is null or p_source not in ('member', 'auto') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_block := public.coin_wallet_block_reason(p_subscriber);
  if v_block is not null then return jsonb_build_object('ok', false, 'reason', v_block); end if;
  -- the pair lock begin_sub_purchase takes too (re-entrant): two taps, or a tap and the renewal sweep, run one after the other
  perform pg_advisory_xact_lock(hashtextextended('frenz:sub_purchase:' || p_subscriber::text || ':' || p_creator::text, 0));
  select * into v_m from public.creator_memberships where creator_id = p_creator and member_id = p_subscriber;
  if v_m.id is not null and v_m.status = 'removed' then return jsonb_build_object('ok', false, 'reason', 'removed'); end if;
  -- paid up beyond the renewal window: nothing to buy yet (the same rule the card checkout applies)
  if v_m.id is not null and v_m.status = 'active' and v_m.billing = 'sub' and v_m.period_end > now() + make_interval(days => greatest(0, coalesce(p_renew_window_days, 3))) then
    return jsonb_build_object('ok', false, 'reason', 'already_active', 'period_end', v_m.period_end);
  end if;

  perform public.ensure_coin_wallet(p_subscriber);
  select * into v_bal from public.ai_product_balances where user_id = p_subscriber and product = 'frenz_coin' for update;
  v_avail := v_bal.balance_cents - v_bal.pending_cents;
  if v_avail < p_total_cents then
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available', v_avail, 'needed', p_total_cents);
  end if;

  v_begun := public.begin_sub_purchase(p_subscriber, p_creator, p_reference, 'wallet', p_price_cents, p_fee_cents, p_total_cents, p_fee_bp,
                                       'USD', p_total_cents::bigint, null, p_period_days, p_hold_days, p_months, p_promotion);
  if coalesce((v_begun ->> 'ok')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'reason', coalesce(v_begun ->> 'reason', 'not_started'));
  end if;

  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents - p_total_cents, updated_at = now()
   where user_id = p_subscriber and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_subscriber, 'frenz_coin', 'purchase', 'settled', -p_total_cents, v_after, 'USD', 'coin-purchase:' || p_reference,
          case when p_source = 'auto' then 'Exclusive subscription (renewed)' else 'Exclusive subscription' end, 0,
          jsonb_build_object('purchase_reference', p_reference, 'creator_id', p_creator, 'months', p_months, 'price_cents', p_price_cents, 'fee_cents', p_fee_cents, 'source', p_source))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);

  v_settled := public.settle_sub_purchase(p_reference, p_total_cents::bigint, 'USD', 'coin-ledger:' || v_ledger::text);
  if coalesce((v_settled ->> 'ok')::boolean, false) is not true then
    -- never coins without access: the debit, the purchase row and this call roll back together
    raise exception 'coin subscription % could not settle: %', p_reference, coalesce(v_settled ->> 'reason', 'unknown');
  end if;
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('coin_sub_purchase', 'sub_purchase', v_settled ->> 'purchase_id', p_reference,
          jsonb_build_object('subscriber_id', p_subscriber, 'creator_id', p_creator, 'total_cents', p_total_cents, 'price_cents', p_price_cents, 'fee_cents', p_fee_cents, 'months', p_months, 'source', p_source, 'ledger_id', v_ledger, 'balance_after', v_after));
  return jsonb_build_object('ok', true, 'purchase_id', v_settled -> 'purchase_id', 'period_end', v_settled -> 'period_end', 'balance', v_after, 'ledger_id', v_ledger);
end;
$$;

revoke all on function public.pay_sub_with_coins(uuid, uuid, text, integer, integer, integer, integer, integer, integer, smallint, uuid, text, integer) from public, anon, authenticated;
grant execute on function public.pay_sub_with_coins(uuid, uuid, text, integer, integer, integer, integer, integer, integer, smallint, uuid, text, integer) to service_role;
