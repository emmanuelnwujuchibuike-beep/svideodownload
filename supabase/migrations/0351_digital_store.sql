-- ═══════════════════════════════════════════════════════════════════════════
--  0351 — the digital code store: wallet purchases fulfilled by prepaid suppliers (2026-12-14)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner spec (2026-12-14): members fund the Frenz Coin wallet (Bachs, crypto), buy gift cards and digital
-- subscriptions with it, and FrenzSave buys the code from an authorised supplier out of a PREPAID supplier balance.
-- The code is shown the moment the supplier confirms delivery. Suppliers: Aphro Gift and DT One (owner choice).
--
-- Money model, reusing the coin wallet (0279, 0347) rather than a second wallet:
--   reserve   store_reserve_order: the price is the DATABASE's (store_products.price_cents), the coins leave the wallet
--             in ONE transaction with a ledger row kind purchase status RESERVED and the order row. Idempotent per
--             (member, idem). The order's reference is the supplier's idempotency key / external id for its whole life.
--   deliver   store_settle_order: only once an encrypted code row exists. The ledger row becomes settled, the cost
--             and margin are recorded on the order.
--   release   store_release_order: a definite supplier failure (or an admin refund). A compensating ledger row kind
--             refund puts the coins back. The original row is marked refunded, never deleted (0278 guard).
--
-- Codes live in store_order_codes, AES-256-GCM ciphertext written by the server (key STORE_CODE_KEY, never in the
-- database). Every table is service role only: members and admins read through the API, which checks ownership.
--
-- Supplier finance is separate from the wallet: balance snapshots read from the supplier API, funding records an
-- admin enters (recorded until evidence is attached and an admin verifies it), and the cost of every delivered order.
-- Bachs balances (pending / available per currency) are snapshotted from GET /v1/balances, labelled by their time.
--
-- No semicolon inside any quoted string or comment. Plain DDL first, dollar-quoted blocks last.

-- ── suppliers ───────────────────────────────────────────────────────────────
create table if not exists public.store_suppliers (
  id                  text primary key,
  name                text not null,
  enabled             boolean not null default false,
  paused_reason       text,
  paused_at           timestamptz,
  currency            text not null,
  low_balance_minor   bigint not null default 0,
  last_balance_minor  bigint,
  last_balance_at     timestamptz,
  updated_at          timestamptz not null default now()
);
alter table public.store_suppliers drop constraint if exists store_suppliers_id_chk;
alter table public.store_suppliers add constraint store_suppliers_id_chk check (id in ('aphrogift', 'dtone'));
insert into public.store_suppliers (id, name, currency) values ('aphrogift', 'Aphro Gift', 'NGN') on conflict (id) do nothing;
insert into public.store_suppliers (id, name, currency) values ('dtone', 'DT One', 'USD') on conflict (id) do nothing;

-- ── the catalogue ───────────────────────────────────────────────────────────
create table if not exists public.store_products (
  id                      uuid primary key default gen_random_uuid(),
  supplier_id             text not null references public.store_suppliers (id),
  supplier_product_id     text not null,
  name                    text not null,
  brand                   text,
  category                text not null default 'gift_card',
  face_value_minor        bigint,
  face_currency           text,
  redemption_country      text,
  redemption_instructions text,
  wholesale_minor         bigint,
  wholesale_currency      text,
  price_cents             bigint,
  enabled                 boolean not null default false,
  supplier_listed         boolean not null default true,
  sort                    integer not null default 0,
  image_url               text,
  synced_at               timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create unique index if not exists store_products_supplier_uidx on public.store_products (supplier_id, supplier_product_id);
create index if not exists store_products_enabled_idx on public.store_products (enabled, sort) where enabled;
alter table public.store_products drop constraint if exists store_products_category_chk;
alter table public.store_products add constraint store_products_category_chk check (category in ('gift_card', 'subscription', 'gaming', 'other'));
alter table public.store_products drop constraint if exists store_products_price_chk;
alter table public.store_products add constraint store_products_price_chk check (price_cents is null or price_cents > 0);
alter table public.store_products drop constraint if exists store_products_enable_chk;
alter table public.store_products add constraint store_products_enable_chk check (not enabled or (price_cents is not null and redemption_country is not null and length(redemption_country) = 2));

-- ── orders ──────────────────────────────────────────────────────────────────
create table if not exists public.store_orders (
  id                   uuid primary key default gen_random_uuid(),
  reference            text not null unique,
  user_id              uuid not null references auth.users (id) on delete cascade,
  idem                 text not null,
  product_id           uuid not null references public.store_products (id),
  supplier_id          text not null references public.store_suppliers (id),
  supplier_product_id  text not null,
  product_name         text not null,
  face_value_minor     bigint,
  face_currency        text,
  redemption_country   text not null,
  instructions         text,
  price_cents          bigint not null,
  status               text not null default 'reserved',
  supplier_order_id    text,
  supplier_item_id     text,
  supplier_status      text,
  cost_minor           bigint,
  cost_currency        text,
  cost_usd_cents       bigint,
  fx_note              text,
  ledger_id            uuid,
  refund_ledger_id     uuid,
  attempts             integer not null default 0,
  next_check_at        timestamptz,
  lease_until          timestamptz,
  last_error           text,
  failure_reason       text,
  created_at           timestamptz not null default now(),
  submitted_at         timestamptz,
  delivered_at         timestamptz,
  closed_at            timestamptz,
  notified_at          timestamptz,
  updated_at           timestamptz not null default now()
);
create unique index if not exists store_orders_idem_uidx on public.store_orders (user_id, idem);
create index if not exists store_orders_user_idx on public.store_orders (user_id, created_at desc);
create index if not exists store_orders_open_idx on public.store_orders (next_check_at) where status in ('reserved', 'submitted', 'processing', 'uncertain');
alter table public.store_orders drop constraint if exists store_orders_status_chk;
alter table public.store_orders add constraint store_orders_status_chk check (status in ('reserved', 'submitted', 'processing', 'uncertain', 'review', 'delivered', 'failed', 'refunded'));
alter table public.store_orders drop constraint if exists store_orders_price_chk;
alter table public.store_orders add constraint store_orders_price_chk check (price_cents > 0);

-- the delivered code, encrypted by the server. One row per order, written once.
create table if not exists public.store_order_codes (
  order_id     uuid primary key references public.store_orders (id) on delete cascade,
  ciphertext   text not null,
  key_version  integer not null default 1,
  created_at   timestamptz not null default now()
);

-- every look at a code by an admin, and every member reveal
create table if not exists public.store_code_access_log (
  id         bigserial primary key,
  order_id   uuid not null references public.store_orders (id) on delete cascade,
  actor_id   uuid,
  role       text not null,
  created_at timestamptz not null default now()
);
create index if not exists store_code_access_order_idx on public.store_code_access_log (order_id, created_at desc);

-- what happened to an order, step by step (never a code)
create table if not exists public.store_order_events (
  id         bigserial primary key,
  order_id   uuid not null references public.store_orders (id) on delete cascade,
  kind       text not null,
  detail     jsonb,
  created_at timestamptz not null default now()
);
create index if not exists store_order_events_order_idx on public.store_order_events (order_id, id);

-- a supplier webhook delivery, once
create table if not exists public.store_supplier_events (
  supplier_id  text not null,
  event_id     text not null,
  type         text,
  received_at  timestamptz not null default now(),
  outcome      text,
  primary key (supplier_id, event_id)
);

-- ── supplier finance ───────────────────────────────────────────────────────
create table if not exists public.store_supplier_balance_snapshots (
  id            bigserial primary key,
  supplier_id   text not null references public.store_suppliers (id),
  balance_minor bigint not null,
  currency      text not null,
  source        text not null default 'api',
  taken_at      timestamptz not null default now()
);
create index if not exists store_supplier_snap_idx on public.store_supplier_balance_snapshots (supplier_id, taken_at desc);

create table if not exists public.store_supplier_fundings (
  id                uuid primary key default gen_random_uuid(),
  supplier_id       text not null references public.store_suppliers (id),
  amount_minor      bigint not null,
  currency          text not null,
  funding_reference text not null,
  evidence_path     text,
  note              text,
  status            text not null default 'recorded',
  recorded_by       uuid,
  verified_by       uuid,
  verified_at       timestamptz,
  created_at        timestamptz not null default now()
);
create unique index if not exists store_supplier_fundings_ref_uidx on public.store_supplier_fundings (supplier_id, funding_reference);
alter table public.store_supplier_fundings drop constraint if exists store_supplier_fundings_status_chk;
alter table public.store_supplier_fundings add constraint store_supplier_fundings_status_chk check (status in ('recorded', 'verified', 'rejected'));
alter table public.store_supplier_fundings drop constraint if exists store_supplier_fundings_amount_chk;
alter table public.store_supplier_fundings add constraint store_supplier_fundings_amount_chk check (amount_minor > 0);
alter table public.store_supplier_fundings drop constraint if exists store_supplier_fundings_verify_chk;
alter table public.store_supplier_fundings add constraint store_supplier_fundings_verify_chk check (status <> 'verified' or evidence_path is not null);

-- ── Bachs merchant balances, as read from GET /v1/balances ─────────────────
create table if not exists public.bachs_balance_snapshots (
  id                bigserial primary key,
  currency          text not null,
  available_minor   bigint not null,
  pending_minor     bigint not null,
  reserve_minor     bigint not null default 0,
  taken_at          timestamptz not null default now()
);
create index if not exists bachs_balance_snap_idx on public.bachs_balance_snapshots (taken_at desc);

-- ── the funding evidence bucket (private) ──────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-evidence', 'store-evidence', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

-- ── the notification type whitelist, restated whole (0322 list plus store_order_update) ──
alter table public.notifications drop constraint if exists notifications_type_chk;
alter table public.notifications add constraint notifications_type_chk check (
  type in (
    'follow','like','love','comment','reply','mention','tag','quote','repost',
    'share','save','profile_view','invite','milestone','repost_engagement',
    'comment_reaction','repost_discovery','reshare',
    'wallpaper_like','wallpaper_save','wallpaper_download',
    'message','message_reaction','message_mention',
    'friend_request','friend_accepted','friend_reminder',
    'download_complete','download_failed','download_ready','processing_finished',
    'community_invite','community_accepted','community_announcement','community_event',
    'news_breaking','news_trending','news_following','news_recommended',
    'subscription_activated','payment_successful','renewal_reminder','premium_expiring',
    'ai_deposit_successful','ai_deposit_failed',
    'security_login','security_new_device','security_password','security_2fa',
    'security_suspicious','security_recovery',
    'security_2fa_disabled','security_recovery_used',
    'security_passkey_enrolled','security_passkey_removed',
    'streak_reminder','streak_milestone','streak_lost',
    'system','admin_broadcast',
    'post_under_review','moderation_appeal_resolved',
    'reward_earned','referral_reward','withdrawal_update',
    'pro_request','pro_accepted','pro_recommendation',
    'member_joined','membership_update','sub_capture',
    'coin_deposit_update','coin_transfer_received','coin_transfer_sent','coin_withdrawal_update','coin_pin_security',
    -- 0322: the engagement engine
    'welcome','feature_tip','come_back','chat_reminder',
    -- 0351: the digital code store
    'store_order_update'
  )
);

alter table public.store_suppliers enable row level security;
alter table public.store_products enable row level security;
alter table public.store_orders enable row level security;
alter table public.store_order_codes enable row level security;
alter table public.store_code_access_log enable row level security;
alter table public.store_order_events enable row level security;
alter table public.store_supplier_events enable row level security;
alter table public.store_supplier_balance_snapshots enable row level security;
alter table public.store_supplier_fundings enable row level security;
alter table public.bachs_balance_snapshots enable row level security;

comment on table public.store_orders is 'A digital code bought from the Frenz Coin wallet (0351). reference = the supplier idempotency key / external id for the whole life of the order. Service role only.';
comment on table public.store_order_codes is 'The delivered code, AES-256-GCM ciphertext from the server (STORE_CODE_KEY). Never readable by anon or authenticated. Service role only.';
comment on table public.store_supplier_fundings is 'Admin-recorded supplier top-ups (0351). recorded = entered, not proven. verified = evidence attached and checked by an admin. Never shown as a verified supplier balance.';
comment on table public.bachs_balance_snapshots is 'Bachs merchant balances per currency, read from GET /v1/balances (0351). Minor units. Shown with their time, never as live.';

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

do $$
declare
  t text;
begin
  foreach t in array array['store_suppliers', 'store_products', 'store_orders', 'store_order_codes', 'store_code_access_log', 'store_order_events', 'store_supplier_events', 'store_supplier_balance_snapshots', 'store_supplier_fundings', 'bachs_balance_snapshots'] loop
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on table public.%I to service_role', t);
  end loop;
  execute 'grant usage, select on all sequences in schema public to service_role';
end
$$;

-- the code row is written once and never changed
create or replace function public.store_order_codes_guard() returns trigger
language plpgsql as $$
begin
  raise exception 'store_order_codes rows are written once (0351)';
end;
$$;

do $$
begin
  execute 'drop trigger if exists store_order_codes_guard on public.store_order_codes';
  execute 'create trigger store_order_codes_guard before update or delete on public.store_order_codes for each row execute function public.store_order_codes_guard()';
end
$$;

-- ── reserve: take the coins and open the order, in one transaction ─────────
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
  if upper(coalesce(p_country, '')) <> upper(v_prod.redemption_country) then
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

-- ── deliver: only with a stored code ────────────────────────────────────────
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
  if not exists (select 1 from public.store_order_codes where order_id = p_order) then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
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
  values ('store_order_delivered', 'store_order', p_order::text, v_o.reference, jsonb_build_object('cents', v_o.price_cents, 'cost_minor', p_cost_minor, 'cost_currency', p_cost_currency, 'cost_usd_cents', p_cost_usd_cents));
  return jsonb_build_object('ok', true);
end;
$$;

-- ── release: the coins go back by a compensating entry ─────────────────────
create or replace function public.store_release_order(p_order uuid, p_status text, p_reason text, p_actor uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_o      public.store_orders%rowtype;
  v_after  bigint;
  v_ledger uuid;
begin
  if p_status not in ('failed', 'refunded') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_o from public.store_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_o.status in ('failed', 'refunded') then return jsonb_build_object('ok', true, 'already', true, 'status', v_o.status); end if;
  -- a delivered code is refunded only by an admin
  if v_o.status = 'delivered' and p_actor is null then return jsonb_build_object('ok', false, 'reason', 'delivered'); end if;

  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_pay:' || v_o.user_id::text, 0));
  perform public.ensure_coin_wallet(v_o.user_id);
  perform 1 from public.ai_product_balances where user_id = v_o.user_id and product = 'frenz_coin' for update;
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents + v_o.price_cents, updated_at = now()
   where user_id = v_o.user_id and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, actor_admin_id, metadata)
  values (v_o.user_id, 'frenz_coin', 'refund', 'settled', v_o.price_cents, v_after, 'USD', v_o.reference, left('Returned: ' || v_o.product_name, 200), 0, p_actor,
          jsonb_build_object('purpose', 'store', 'order', v_o.id, 'reason', left(coalesce(p_reason, ''), 120)))
  returning id into v_ledger;
  perform set_config('frenz.coin_writer', 'off', true);
  update public.ai_product_ledger set status = 'refunded', updated_at = now() where id = v_o.ledger_id and status in ('reserved', 'settled');

  update public.store_orders
     set status = p_status, refund_ledger_id = v_ledger, failure_reason = left(coalesce(p_reason, ''), 200), closed_at = now(),
         next_check_at = null, lease_until = null, updated_at = now()
   where id = p_order;
  insert into public.store_order_events (order_id, kind, detail) values (p_order, p_status, jsonb_build_object('reason', left(coalesce(p_reason, ''), 200), 'actor', p_actor, 'balance_after', v_after));
  insert into public.financial_audit_log (action, target_type, target_id, reference, actor_id, details)
  values ('store_order_' || p_status, 'store_order', p_order::text, v_o.reference, p_actor, jsonb_build_object('cents', v_o.price_cents, 'refund_ledger_id', v_ledger, 'reason', left(coalesce(p_reason, ''), 200), 'previous_status', v_o.status));
  return jsonb_build_object('ok', true, 'status', p_status, 'balance', v_after);
end;
$$;

do $$
begin
  execute 'revoke all on function public.store_reserve_order(uuid, uuid, text, bigint, text) from public, anon, authenticated';
  execute 'grant execute on function public.store_reserve_order(uuid, uuid, text, bigint, text) to service_role';
  execute 'revoke all on function public.store_settle_order(uuid, text, text, text, bigint, text, bigint, text) from public, anon, authenticated';
  execute 'grant execute on function public.store_settle_order(uuid, text, text, text, bigint, text, bigint, text) to service_role';
  execute 'revoke all on function public.store_release_order(uuid, text, text, uuid) from public, anon, authenticated';
  execute 'grant execute on function public.store_release_order(uuid, text, text, uuid) to service_role';
end
$$;

-- ── the admin financial overview, summed in SQL (no 1000-row truncation) ───
create or replace function public.store_finance_totals() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'wallet', (select jsonb_build_object(
        'liabilities_cents', coalesce(sum(balance_cents), 0),
        'pending_cents', coalesce(sum(pending_cents), 0),
        'wallets', count(*))
      from public.ai_product_balances where product = 'frenz_coin'),
    'deposits', (select coalesce(jsonb_agg(jsonb_build_object('provider', provider, 'currency', paid_currency, 'count', n, 'credited_cents', cents, 'paid_minor', paid, 'last30_cents', cents30)), '[]'::jsonb)
      from (select provider, paid_currency, count(*) as n, sum(amount_cents) as cents, sum(paid_minor) as paid,
                   sum(amount_cents) filter (where settled_at >= now() - interval '30 days') as cents30
              from public.coin_deposits where status <> 'reversed' group by provider, paid_currency) d),
    'store', (select jsonb_build_object(
        'delivered_count', count(*) filter (where status = 'delivered'),
        'gross_sales_cents', coalesce(sum(price_cents) filter (where status = 'delivered'), 0),
        'supplier_cost_usd_cents', coalesce(sum(cost_usd_cents) filter (where status = 'delivered'), 0),
        'cost_unknown_count', count(*) filter (where status = 'delivered' and cost_usd_cents is null),
        'reserved_count', count(*) filter (where status in ('reserved', 'submitted', 'processing', 'uncertain', 'review')),
        'reserved_cents', coalesce(sum(price_cents) filter (where status in ('reserved', 'submitted', 'processing', 'uncertain', 'review')), 0),
        'refunded_count', count(*) filter (where status in ('failed', 'refunded')),
        'refunded_cents', coalesce(sum(price_cents) filter (where status in ('failed', 'refunded')), 0),
        'review_count', count(*) filter (where status = 'review'))
      from public.store_orders),
    'at', now()
  )
$$;

do $$
begin
  execute 'revoke all on function public.store_finance_totals() from public, anon, authenticated';
  execute 'grant execute on function public.store_finance_totals() to service_role';
end
$$;
