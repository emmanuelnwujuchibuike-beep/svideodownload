-- ═══════════════════════════════════════════════════════════════════════════
--  0357 — Bank-transfer top-ups through the Bachs virtual account (2026-12-18)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner: "All financial top should use the Bachs payment top up and Virtual account". From docs.bachs.io (read
-- 2026-12-18, guides/virtual-accounts/overview): a virtual account is ONE permanent NGN number per Bachs account, not
-- one per customer. Every deposit arrives as a signed collection.succeeded with checkout_id null and the sender's
-- details (any of them may be null), and matching it to a customer is the merchant's job.
--
-- So Frenz has one number, and each member puts their 10-digit wallet number in the transfer narration. A deposit is
-- credited to a member when (1) the sending bank account is one they have paid from before, or (2) the narration holds
-- exactly one member's wallet number. Anything else waits in an admin review queue. Nothing is guessed.
--
--   bachs_virtual_accounts   the Frenz number per currency, as Bachs answered it. Service role only.
--   bank_transfer_deposits   one row per Bachs charge (the charge id is unique, so a redelivered event credits once),
--                            with the sender details Bachs passed on and how it was matched or why it was not.
--   bank_transfer_payers     a sending bank account confirmed as one member's. Written when a deposit from it is
--                            credited by its wallet number or by an admin. The first member keeps it.
--
-- A credited deposit goes through the SAME coin_deposits row and hold as a checkout deposit (provider bachs), so the
-- release sweep, the history and the admin views treat it the same way. Bachs deposits cannot be refunded through the
-- API, so there is no automatic refund path.
--
-- No semicolon inside any quoted string or comment. Plain DDL first, dollar-quoted blocks last.

create table if not exists public.bachs_virtual_accounts (
  currency        text primary key,
  va_id           text not null,
  account_number  text not null,
  account_name    text not null,
  bank_name       text not null,
  bank_code       text,
  status          text not null,
  updated_at      timestamptz not null default now(),
  constraint bachs_virtual_accounts_currency_chk check (currency = 'NGN')
);
alter table public.bachs_virtual_accounts enable row level security;
revoke all on table public.bachs_virtual_accounts from public, anon, authenticated;
grant all on table public.bachs_virtual_accounts to service_role;
comment on table public.bachs_virtual_accounts is 'The Frenz Bachs virtual account number per currency (0357), as Bachs answered it. Service role only.';

create table if not exists public.bank_transfer_deposits (
  charge_id          text primary key,
  event_id           text,
  amount_minor       bigint not null,
  currency           text not null,
  settlement_minor   bigint,
  fee_minor          bigint,
  sender_name        text,
  sender_bank        text,
  sender_bank_code   text,
  sender_account     text,
  narration          text,
  session_id         text,
  va_account_number  text,
  received_at        timestamptz not null default now(),
  status             text not null default 'unmatched',
  review_reason      text,
  user_id            uuid,
  match_method       text,
  amount_cents       bigint,
  fx_minor_per_usd   numeric,
  coin_reference     text,
  resolved_by        uuid,
  resolved_at        timestamptz,
  note               text,
  constraint bank_transfer_deposits_amount_chk check (amount_minor > 0),
  constraint bank_transfer_deposits_status_chk check (status in ('unmatched', 'credited', 'rejected')),
  constraint bank_transfer_deposits_method_chk check (match_method is null or match_method in ('known_sender', 'narration', 'admin')),
  constraint bank_transfer_deposits_credited_chk check ((status = 'credited') = (user_id is not null and amount_cents is not null and amount_cents > 0 and coin_reference is not null))
);
create index if not exists bank_transfer_deposits_review_idx on public.bank_transfer_deposits (received_at desc) where status = 'unmatched';
create index if not exists bank_transfer_deposits_user_idx on public.bank_transfer_deposits (user_id, received_at desc);
alter table public.bank_transfer_deposits enable row level security;
revoke all on table public.bank_transfer_deposits from public, anon, authenticated;
grant all on table public.bank_transfer_deposits to service_role;
comment on table public.bank_transfer_deposits is 'One row per bank transfer into the Frenz Bachs virtual account (0357): the amount, the sender details the bank passed on, how it was matched to a member or why it waits for review. Service role only.';

create table if not exists public.bank_transfer_payers (
  bank_code       text not null default '',
  account_number  text not null,
  user_id         uuid not null,
  source_charge   text,
  confirmed_at    timestamptz not null default now(),
  primary key (bank_code, account_number)
);
create index if not exists bank_transfer_payers_user_idx on public.bank_transfer_payers (user_id);
alter table public.bank_transfer_payers enable row level security;
revoke all on table public.bank_transfer_payers from public, anon, authenticated;
grant all on table public.bank_transfer_payers to service_role;
comment on table public.bank_transfer_payers is 'A sending bank account confirmed as one member''s (0357), so later transfers from it are credited to them. Service role only.';

-- record a received deposit once (a redelivery or a replay finds the row and changes nothing)
create or replace function public.record_bank_transfer_deposit(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_row public.bank_transfer_deposits%rowtype;
begin
  if coalesce(p ->> 'charge_id', '') = '' or coalesce((p ->> 'amount_minor')::bigint, 0) <= 0 or coalesce(p ->> 'currency', '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  insert into public.bank_transfer_deposits (charge_id, event_id, amount_minor, currency, settlement_minor, fee_minor, sender_name, sender_bank, sender_bank_code, sender_account, narration, session_id, va_account_number)
  values (p ->> 'charge_id', p ->> 'event_id', (p ->> 'amount_minor')::bigint, upper(p ->> 'currency'), (p ->> 'settlement_minor')::bigint, (p ->> 'fee_minor')::bigint,
          left(p ->> 'sender_name', 120), left(p ->> 'sender_bank', 120), left(p ->> 'sender_bank_code', 20), left(p ->> 'sender_account', 20), left(p ->> 'narration', 200), left(p ->> 'session_id', 80), left(p ->> 'va_account_number', 20))
  on conflict (charge_id) do nothing;
  select * into v_row from public.bank_transfer_deposits where charge_id = p ->> 'charge_id';
  return jsonb_build_object('ok', true, 'status', v_row.status, 'user_id', v_row.user_id);
end;
$$;

-- credit one deposit to one member: the coins, the coin_deposits row and its hold, the payer memory, the audit line
create or replace function public.credit_bank_transfer_deposit(p_charge_id text, p_user uuid, p_amount_cents bigint, p_fx numeric, p_method text, p_hold_hours integer, p_admin uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d       public.bank_transfer_deposits%rowtype;
  v_ref     text;
  v_hold    integer;
  v_release timestamptz;
  v_after   bigint;
  v_id      uuid;
begin
  if p_user is null or p_amount_cents is null or p_amount_cents <= 0 or p_method not in ('known_sender', 'narration', 'admin') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if p_method = 'admin' and p_admin is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_d from public.bank_transfer_deposits where charge_id = p_charge_id for update;
  if v_d.charge_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_d.status = 'credited' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'user_id', v_d.user_id, 'amount', v_d.amount_cents);
  end if;
  -- a rejected deposit is reopened only by an admin
  if v_d.status = 'rejected' and p_method <> 'admin' then return jsonb_build_object('ok', false, 'reason', 'rejected'); end if;

  v_ref := 'frenz_cd_va_' || regexp_replace(p_charge_id, '[^A-Za-z0-9_-]', '', 'g');
  v_hold := greatest(0, least(2160, coalesce(p_hold_hours, 1)));
  v_release := now() + make_interval(hours => v_hold);

  perform public.ensure_coin_wallet(p_user);
  perform 1 from public.ai_product_balances where user_id = p_user and product = 'frenz_coin' for update;
  perform set_config('frenz.coin_writer', 'on', true);
  update public.ai_product_balances set balance_cents = balance_cents + p_amount_cents, pending_cents = pending_cents + p_amount_cents, updated_at = now()
   where user_id = p_user and product = 'frenz_coin' returning balance_cents into v_after;
  insert into public.ai_product_ledger (user_id, product, kind, status, delta_cents, balance_after_cents, currency, reference, note, withdrawable_part, metadata)
  values (p_user, 'frenz_coin', 'deposit', 'reserved', p_amount_cents, v_after, 'USD', 'coin-deposit:' || v_ref, 'Bank transfer (on hold)', 0,
          jsonb_build_object('deposit_reference', v_ref, 'provider', 'bachs', 'channel', 'bank_transfer', 'charge_id', p_charge_id, 'hold_hours', v_hold, 'release_at', v_release))
  returning id into v_id;
  perform set_config('frenz.coin_writer', 'off', true);
  insert into public.coin_deposits (reference, user_id, amount_cents, provider, charge_id, paid_minor, paid_currency, hold_hours, release_at, ledger_id, rules_snapshot)
  values (v_ref, p_user, p_amount_cents, 'bachs', p_charge_id, v_d.amount_minor, v_d.currency, v_hold, v_release, v_id,
          jsonb_build_object('channel', 'bank_transfer', 'match', p_method, 'fx_minor_per_usd', p_fx, 'settlement_minor', v_d.settlement_minor, 'fee_minor', v_d.fee_minor));
  update public.bank_transfer_deposits
     set status = 'credited', user_id = p_user, match_method = p_method, amount_cents = p_amount_cents, fx_minor_per_usd = p_fx, coin_reference = v_ref,
         resolved_by = p_admin, resolved_at = now(), note = coalesce(left(p_note, 300), note), review_reason = null
   where charge_id = p_charge_id;
  -- remember the sending account for next time, unless another member already holds it
  if v_d.sender_account is not null and p_method in ('narration', 'admin') then
    insert into public.bank_transfer_payers (bank_code, account_number, user_id, source_charge)
    values (coalesce(v_d.sender_bank_code, ''), v_d.sender_account, p_user, p_charge_id)
    on conflict (bank_code, account_number) do nothing;
  end if;
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('bank_transfer_deposit_credited', 'coin_deposit', p_user::text, v_ref,
          jsonb_build_object('charge_id', p_charge_id, 'amount_cents', p_amount_cents, 'paid_minor', v_d.amount_minor, 'paid_currency', v_d.currency, 'fx_minor_per_usd', p_fx,
                             'match', p_method, 'admin', p_admin, 'note', left(p_note, 300), 'hold_hours', v_hold, 'ledger_id', v_id));
  return jsonb_build_object('ok', true, 'user_id', p_user, 'amount', p_amount_cents, 'reference', v_ref, 'release_at', v_release, 'hold_hours', v_hold);
end;
$$;

-- leave a deposit unmatched with a reason (the webhook) or reject it (an admin: sent back through Bachs support)
create or replace function public.flag_bank_transfer_deposit(p_charge_id text, p_status text, p_reason text, p_admin uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_d public.bank_transfer_deposits%rowtype;
begin
  if p_status not in ('unmatched', 'rejected') or (p_status = 'rejected' and p_admin is null) then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_d from public.bank_transfer_deposits where charge_id = p_charge_id for update;
  if v_d.charge_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_d.status = 'credited' then return jsonb_build_object('ok', false, 'reason', 'credited'); end if;
  update public.bank_transfer_deposits
     set status = p_status, review_reason = left(p_reason, 200), resolved_by = case when p_status = 'rejected' then p_admin else resolved_by end,
         resolved_at = case when p_status = 'rejected' then now() else resolved_at end
   where charge_id = p_charge_id;
  if p_status = 'rejected' then
    insert into public.financial_audit_log (action, target_type, target_id, reference, details)
    values ('bank_transfer_deposit_rejected', 'coin_deposit', null, p_charge_id, jsonb_build_object('admin', p_admin, 'reason', left(p_reason, 200), 'paid_minor', v_d.amount_minor, 'paid_currency', v_d.currency));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

do $$
begin
  revoke all on function public.record_bank_transfer_deposit(jsonb) from public, anon, authenticated;
  grant execute on function public.record_bank_transfer_deposit(jsonb) to service_role;
  revoke all on function public.credit_bank_transfer_deposit(text, uuid, bigint, numeric, text, integer, uuid, text) from public, anon, authenticated;
  grant execute on function public.credit_bank_transfer_deposit(text, uuid, bigint, numeric, text, integer, uuid, text) to service_role;
  revoke all on function public.flag_bank_transfer_deposit(text, text, text, uuid) from public, anon, authenticated;
  grant execute on function public.flag_bank_transfer_deposit(text, text, text, uuid) to service_role;
end;
$$;
