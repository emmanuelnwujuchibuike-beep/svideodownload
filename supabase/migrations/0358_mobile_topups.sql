-- 0358 (owner 2026-12-18): airtime, data and bill payment from the Frenz Coin wallet.
--
-- These are real-world goods, used outside the app (a phone line, an electricity meter, a TV account), so they are
-- paid from the wallet and never through in-app purchase. The supplier is DT One (DVS API, read 2026-12-18):
--   lookup   POST /lookup/mobile-number { mobile_number (E.164) }   → the operators for that number
--   plans    GET  /products?operator_id=… | ?service_id=3&country_iso_code=…   (FIXED_VALUE_RECHARGE only)
--   buy      POST /async/transactions { external_id, product_id, auto_confirm, credit_party_identifier }
--            credit_party_identifier.mobile_number (E.164) or .account_number (≤ 90 characters)
--
-- A top-up is a store order of kind 'topup': the same reserve → submit → check → settle or release engine, the same
-- ledger, the same 10-minute sweep, the same admin desk. What is different: there is no catalogue row (plans are
-- read live from DT One, and the server re-reads the plan and re-prices it before any coin is taken), there is a
-- recipient, and delivery is DT One's COMPLETED status — there is no code to store.
--
-- Ranged products (an amount the member types, e.g. most electricity bills) are NOT sold yet: their wholesale
-- price is a rate, and a rate is not charged until it is proven against DT One's own transaction prices. Planned.

alter table public.store_orders add column if not exists kind text not null default 'code';
alter table public.store_orders add column if not exists service text;
alter table public.store_orders add column if not exists recipient_kind text;
alter table public.store_orders add column if not exists recipient text;
alter table public.store_orders add column if not exists operator_name text;
alter table public.store_orders alter column product_id drop not null;

alter table public.store_orders drop constraint if exists store_orders_kind_chk;
alter table public.store_orders add constraint store_orders_kind_chk check (
  (kind = 'code' and product_id is not null and recipient is null)
  or (kind = 'topup' and product_id is null and service in ('airtime', 'data', 'bill')
      and recipient_kind in ('mobile_number', 'account_number') and recipient is not null and length(recipient) between 1 and 90)
);

-- the owner's switch for top-ups, apart from the supplier's gift-card switch
alter table public.store_suppliers add column if not exists topups_enabled boolean not null default true;
-- top-up price = wholesale cost in US cents × (1 + topup_margin_bps), rounded up, + topup_markup_cents. Its own
-- numbers, apart from the gift cards' flat $1: a $1 profit on a $1 recharge would double it. Default 6 % (the
-- owner's "small general fee of 6 %, editable"), no flat amount. Both editable in the admin store page.
alter table public.store_suppliers add column if not exists topup_margin_bps integer not null default 600;
alter table public.store_suppliers add column if not exists topup_markup_cents bigint not null default 0;
alter table public.store_suppliers drop constraint if exists store_suppliers_topup_price_chk;
alter table public.store_suppliers add constraint store_suppliers_topup_price_chk check (topup_margin_bps between 0 and 5000 and topup_markup_cents between 0 and 10000);

-- ── reserve a top-up: the server has re-read the plan from DT One and priced it ─────────────────
create or replace function public.store_reserve_topup(
  p_user uuid, p_idem text, p_supplier text, p_supplier_product_id text, p_name text, p_service text,
  p_operator text, p_recipient_kind text, p_recipient text, p_face_minor bigint, p_face_currency text,
  p_country text, p_price_cents bigint
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_block  text;
  v_prior  public.store_orders%rowtype;
  v_sup    public.store_suppliers%rowtype;
  v_bal    public.ai_product_balances%rowtype;
  v_avail  bigint;
  v_after  bigint;
  v_ledger uuid;
  v_ref    text;
  v_id     uuid;
begin
  if p_user is null or p_idem is null or length(p_idem) < 8 or length(p_idem) > 120
     or p_supplier_product_id is null or length(p_supplier_product_id) > 40 or p_name is null
     or p_service not in ('airtime', 'data', 'bill') or p_recipient_kind not in ('mobile_number', 'account_number')
     or p_recipient is null or length(p_recipient) < 1 or length(p_recipient) > 90
     or (p_recipient_kind = 'mobile_number' and p_recipient !~ '^\+[1-9][0-9]{6,14}$')
     or p_price_cents is null or p_price_cents <= 0 or p_price_cents > 10000000 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_block := public.coin_wallet_block_reason(p_user);
  if v_block is not null then return jsonb_build_object('ok', false, 'reason', v_block); end if;
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_pay:' || p_user::text, 0));

  select * into v_prior from public.store_orders where user_id = p_user and idem = p_idem;
  if found then
    if v_prior.kind <> 'topup' or v_prior.supplier_product_id <> p_supplier_product_id or v_prior.recipient <> p_recipient then
      return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict');
    end if;
    return jsonb_build_object('ok', true, 'already', true, 'order_id', v_prior.id, 'reference', v_prior.reference, 'status', v_prior.status);
  end if;

  select * into v_sup from public.store_suppliers where id = p_supplier;
  if not found or not v_sup.enabled or not v_sup.topups_enabled or v_sup.paused_reason is not null then
    return jsonb_build_object('ok', false, 'reason', 'supplier_paused');
  end if;

  perform public.ensure_coin_wallet(p_user);
  select * into v_bal from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  v_avail := v_bal.balance_cents - v_bal.pending_cents;
  if v_avail < p_price_cents then
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available', v_avail, 'needed', p_price_cents);
  end if;

  v_ref := 'frzord_' || replace(gen_random_uuid()::text, '-', '');
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents - p_price_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_user, 'frenz_coin', 'purchase', 'reserved', -p_price_cents, v_after, 'USD', v_ref, left(p_name, 200), 0,
          jsonb_build_object('purpose', 'topup', 'service', p_service, 'supplier_product', p_supplier_product_id))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);

  insert into public.store_orders (reference, user_id, idem, kind, product_id, supplier_id, supplier_product_id, product_name, face_value_minor, face_currency,
                                   redemption_country, price_cents, status, ledger_id, next_check_at, service, recipient_kind, recipient, operator_name)
  values (v_ref, p_user, p_idem, 'topup', null, p_supplier, p_supplier_product_id, left(p_name, 200), p_face_minor, upper(p_face_currency),
          upper(nullif(p_country, '')), p_price_cents, 'reserved', v_ledger, now() + interval '1 minute', p_service, p_recipient_kind, p_recipient, left(p_operator, 120))
  returning id into v_id;

  insert into public.store_order_events (order_id, kind, detail) values (v_id, 'reserved', jsonb_build_object('cents', p_price_cents, 'balance_after', v_after, 'kind', 'topup'));
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('store_order_reserved', 'store_order', v_id::text, v_ref, jsonb_build_object('kind', 'topup', 'service', p_service, 'supplier', p_supplier, 'supplier_product', p_supplier_product_id, 'cents', p_price_cents, 'ledger_id', v_ledger));
  return jsonb_build_object('ok', true, 'order_id', v_id, 'reference', v_ref, 'status', 'reserved', 'balance', v_after);
end;
$$;

-- ── a code order whose key was already used by a top-up is a conflict, never "already done" ─────
create or replace function public.store_reserve_order(
  p_user uuid, p_product uuid, p_idem text, p_expected_cents bigint, p_country text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_block  text;
  v_prior  public.store_orders%rowtype;
  v_prod   public.store_products%rowtype;
  v_sup    public.store_suppliers%rowtype;
  v_bal    public.ai_product_balances%rowtype;
  v_avail  bigint;
  v_after  bigint;
  v_ledger uuid;
  v_ref    text;
  v_id     uuid;
begin
  if p_user is null or p_product is null or p_idem is null or length(p_idem) < 8 or length(p_idem) > 120
     or p_expected_cents is null or p_expected_cents <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_block := public.coin_wallet_block_reason(p_user);
  if v_block is not null then return jsonb_build_object('ok', false, 'reason', v_block); end if;
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_pay:' || p_user::text, 0));

  select * into v_prior from public.store_orders where user_id = p_user and idem = p_idem;
  if found then
    if v_prior.kind <> 'code' or v_prior.product_id is distinct from p_product then return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'already', true, 'order_id', v_prior.id, 'reference', v_prior.reference, 'status', v_prior.status);
  end if;

  select * into v_prod from public.store_products where id = p_product;
  if not found or not v_prod.enabled or not v_prod.supplier_listed then return jsonb_build_object('ok', false, 'reason', 'unavailable'); end if;
  select * into v_sup from public.store_suppliers where id = v_prod.supplier_id;
  if not found or not v_sup.enabled or v_sup.paused_reason is not null then return jsonb_build_object('ok', false, 'reason', 'supplier_paused'); end if;
  if v_prod.price_cents <> p_expected_cents then
    return jsonb_build_object('ok', false, 'reason', 'price_changed', 'price', v_prod.price_cents);
  end if;
  if v_prod.redemption_country is not null and upper(coalesce(p_country, '')) <> upper(v_prod.redemption_country) then
    return jsonb_build_object('ok', false, 'reason', 'country_mismatch', 'country', v_prod.redemption_country);
  end if;

  perform public.ensure_coin_wallet(p_user);
  select * into v_bal from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  v_avail := v_bal.balance_cents - v_bal.pending_cents;
  if v_avail < v_prod.price_cents then
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available', v_avail, 'needed', v_prod.price_cents);
  end if;

  v_ref := 'frzord_' || replace(gen_random_uuid()::text, '-', '');
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents - v_prod.price_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_user, 'frenz_coin', 'purchase', 'reserved', -v_prod.price_cents, v_after, 'USD', v_ref, left(v_prod.name, 200), 0,
          jsonb_build_object('purpose', 'store', 'product', v_prod.id))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);

  insert into public.store_orders (reference, user_id, idem, product_id, supplier_id, supplier_product_id, product_name, face_value_minor, face_currency,
                                   redemption_country, instructions, price_cents, status, ledger_id, next_check_at)
  values (v_ref, p_user, p_idem, v_prod.id, v_prod.supplier_id, v_prod.supplier_product_id, v_prod.name, v_prod.face_value_minor, v_prod.face_currency,
          upper(v_prod.redemption_country), v_prod.redemption_instructions, v_prod.price_cents, 'reserved', v_ledger, now() + interval '1 minute')
  returning id into v_id;

  insert into public.store_order_events (order_id, kind, detail) values (v_id, 'reserved', jsonb_build_object('cents', v_prod.price_cents, 'balance_after', v_after));
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('store_order_reserved', 'store_order', v_id::text, v_ref, jsonb_build_object('product', v_prod.id, 'supplier', v_prod.supplier_id, 'cents', v_prod.price_cents, 'ledger_id', v_ledger));
  return jsonb_build_object('ok', true, 'order_id', v_id, 'reference', v_ref, 'status', 'reserved', 'balance', v_after);
end;
$$;


-- ── deliver: a code order only with its stored code; a top-up on the supplier's COMPLETED ─────
create or replace function public.store_settle_order(
  p_order uuid, p_supplier_order_id text, p_supplier_item_id text, p_supplier_status text,
  p_cost_minor bigint, p_cost_currency text, p_cost_usd_cents bigint, p_fx_note text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_o public.store_orders%rowtype;
begin
  select * into v_o from public.store_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_o.status = 'delivered' then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_o.status not in ('reserved', 'submitted', 'processing', 'uncertain', 'review') then
    return jsonb_build_object('ok', false, 'reason', 'not_settleable', 'status', v_o.status);
  end if;
  if v_o.kind = 'code' and not exists (select 1 from public.store_order_codes where order_id = p_order) then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if v_o.kind = 'topup' and upper(coalesce(p_supplier_status, '')) <> 'COMPLETED' then
    return jsonb_build_object('ok', false, 'reason', 'not_completed');
  end if;
  update public.ai_product_ledger set status = 'settled', updated_at = now() where id = v_o.ledger_id and status = 'reserved';
  update public.store_orders
     set status = 'delivered', supplier_order_id = coalesce(p_supplier_order_id, supplier_order_id), supplier_item_id = coalesce(p_supplier_item_id, supplier_item_id),
         supplier_status = left(coalesce(p_supplier_status, supplier_status), 60), cost_minor = p_cost_minor, cost_currency = upper(p_cost_currency),
         cost_usd_cents = p_cost_usd_cents, fx_note = left(p_fx_note, 200), delivered_at = now(), closed_at = now(), next_check_at = null,
         lease_until = null, last_error = null, updated_at = now()
   where id = p_order;
  insert into public.store_order_events (order_id, kind, detail) values (p_order, 'delivered', jsonb_build_object('supplier_order', p_supplier_order_id, 'cost_minor', p_cost_minor, 'cost_currency', p_cost_currency, 'cost_usd_cents', p_cost_usd_cents));
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('store_order_delivered', 'store_order', p_order::text, v_o.reference, jsonb_build_object('kind', v_o.kind, 'cents', v_o.price_cents, 'cost_minor', p_cost_minor, 'cost_currency', p_cost_currency, 'cost_usd_cents', p_cost_usd_cents));
  return jsonb_build_object('ok', true);
end;
$$;

do $$
begin
  execute 'revoke all on function public.store_reserve_topup(uuid, text, text, text, text, text, text, text, text, bigint, text, text, bigint) from public, anon, authenticated';
  execute 'grant execute on function public.store_reserve_topup(uuid, text, text, text, text, text, text, text, text, bigint, text, text, bigint) to service_role';
  execute 'revoke all on function public.store_settle_order(uuid, text, text, text, bigint, text, bigint, text) from public, anon, authenticated';
  execute 'grant execute on function public.store_settle_order(uuid, text, text, text, bigint, text, bigint, text) to service_role';
end
$$;
