-- 0352 (owner 2026-12-14): the store runs by itself. Nothing waits for an admin switch.
--
--   * both suppliers are on. A supplier still sells nothing until its API keys exist (lib/store/config.ts), and an
--     admin can still pause one.
--   * a synced product goes live by itself with an automatic price: the wholesale cost in US cents (at the market
--     rate) plus the supplier margin_bps, rounded up. An admin price stops the automatic price for that product
--     (price_auto false).
--   * a redemption country is shown when the supplier gives one and is no longer required to sell.
--   * catalog_synced_at lets the cron sweep re-read each catalogue every 6 hours.

alter table public.store_suppliers alter column enabled set default true;
update public.store_suppliers set enabled = true where enabled = false and paused_reason is null;
alter table public.store_suppliers add column if not exists margin_bps integer not null default 1000;
alter table public.store_suppliers add column if not exists catalog_synced_at timestamptz;
alter table public.store_suppliers drop constraint if exists store_suppliers_margin_chk;
alter table public.store_suppliers add constraint store_suppliers_margin_chk check (margin_bps between 0 and 10000);

alter table public.store_products add column if not exists price_auto boolean not null default true;
alter table public.store_products alter column enabled set default true;
alter table public.store_products drop constraint if exists store_products_enable_chk;
alter table public.store_products add constraint store_products_enable_chk check (not enabled or price_cents is not null);

alter table public.store_orders alter column redemption_country drop not null;

-- reserve: the country is checked only when the product names one. Everything else is 0351 unchanged.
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
    if v_prior.product_id <> p_product then return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict'); end if;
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
