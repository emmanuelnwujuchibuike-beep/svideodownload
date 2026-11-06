-- ═══════════════════════════════════════════════════════════════════════════
--  0324 — Guarded manual Frenz Coin deduction, the twin of manual funding (2026-11-06)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-06: "admin should be able to deduct user Frenz coin same way admin can manually add, admin should manually
-- deduct for fraud, plan usage or any reason."
--
-- admin_deduct_coin_wallet has the same locks as admin_fund_coin_wallet (0301): an UNLOCKED dashboard session of that
-- admin + a FRESH PIN entry + a reason + a once-only reference, in ONE transaction with the debit. The same caps, counted
-- apart from fundings: 100,000 cents ($1,000) per deduction and 500,000 cents ($5,000) per admin per rolling 24 hours.
-- A deduction takes only AVAILABLE coins (adjust_coin_balance refuses more), so a balance never goes negative and coins
-- pending or on hold are untouched. Each deduction is an append-only admin_coin_deductions row, an append-only ledger row
-- and a financial_audit_log row.
--
-- The reason stays with the operators: the ledger row carries only the words "Manual deduction", because a member's own
-- ledger rows are in their account export, and the wallet shows them "Balance correction".
--
-- Depends on 0279, 0298 and 0301. Safe to run twice. No semicolon inside any quoted string. Every dollar-quoted block is last.

create table if not exists public.admin_coin_deductions (
  id           uuid primary key default gen_random_uuid(),
  admin_id     uuid not null,
  user_id      uuid not null,
  amount_cents bigint not null,
  category     text not null,
  reason       text not null,
  reference    text not null,
  session_id   uuid not null,
  ledger_id    uuid not null,
  created_at   timestamptz not null default now(),
  constraint admin_coin_deductions_amount_chk check (amount_cents > 0 and amount_cents <= 100000),
  constraint admin_coin_deductions_category_chk check (category in ('fraud', 'plan_usage', 'other')),
  constraint admin_coin_deductions_reason_chk check (char_length(btrim(reason)) between 5 and 200),
  constraint admin_coin_deductions_self_chk check (admin_id <> user_id)
);
create unique index if not exists admin_coin_deductions_ref_uidx on public.admin_coin_deductions (reference);
create index if not exists admin_coin_deductions_admin_idx on public.admin_coin_deductions (admin_id, created_at desc);
create index if not exists admin_coin_deductions_user_idx on public.admin_coin_deductions (user_id, created_at desc);
alter table public.admin_coin_deductions enable row level security;
revoke all on public.admin_coin_deductions from public, anon, authenticated;
grant select on public.admin_coin_deductions to service_role;
comment on table public.admin_coin_deductions is 'Manual Frenz Coin deductions by an admin (0324). Written only by admin_deduct_coin_wallet (unlocked dashboard + a fresh PIN). Append-only: never updated or deleted. The service role may read, never write. No foreign keys: history outlives an account.';

drop trigger if exists admin_coin_deductions_append_only on public.admin_coin_deductions;
create trigger admin_coin_deductions_append_only before update or delete on public.admin_coin_deductions
  for each row execute function public.financial_append_only_guard();

create or replace function public.admin_deduct_coin_wallet(
  p_admin uuid, p_session uuid, p_token_hash bytea, p_attempt uuid, p_pin_key bytea,
  p_account_number text, p_amount bigint, p_category text, p_reason text, p_reference text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user  uuid;
  v_prior public.admin_coin_deductions%rowtype;
  v_day   bigint;
  v_adj   jsonb;
  v_id    uuid;
begin
  if p_admin is null or p_session is null or p_attempt is null or p_amount is null or p_amount <= 0 or p_amount > 100000
     or coalesce(p_category, '') not in ('fraud', 'plan_usage', 'other')
     or coalesce(char_length(btrim(p_reason)), 0) not between 5 and 200 or coalesce(p_reference, '') !~ '^[A-Za-z0-9_-]{16,80}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  -- the replay answers the committed deduction, without a second PIN check
  select * into v_prior from public.admin_coin_deductions where reference = p_reference;
  if v_prior.id is not null then
    if v_prior.admin_id <> p_admin or v_prior.amount_cents <> p_amount then return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', true, 'duplicate', true, 'deduction_id', v_prior.id);
  end if;
  if coalesce(public.admin_lock_session_stage(p_admin, p_session, p_token_hash), '') <> 'unlocked' then
    return jsonb_build_object('ok', false, 'reason', 'locked');
  end if;
  if public.admin_lock_check(p_admin, p_attempt, 'fund', 'pin', p_pin_key, null) <> 'ok' then
    return jsonb_build_object('ok', false, 'reason', 'authorization_failed');
  end if;
  select user_id into v_user from public.wallet_accounts where account_number = p_account_number;
  if v_user is null then return jsonb_build_object('ok', false, 'reason', 'no_recipient'); end if;
  if v_user = p_admin then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  -- one admin's deductions queue on their credentials row: the 24-hour sum is exact
  perform 1 from public.admin_lock_credentials where user_id = p_admin for update;
  select coalesce(sum(amount_cents), 0) into v_day from public.admin_coin_deductions where admin_id = p_admin and created_at > now() - interval '24 hours';
  if v_day + p_amount > 500000 then return jsonb_build_object('ok', false, 'reason', 'daily_cap', 'used', v_day, 'cap', 500000); end if;
  v_adj := public.adjust_coin_balance(v_user, -p_amount, 'admin-deduct:' || p_reference, 'Manual deduction', p_admin, false);
  if not coalesce((v_adj ->> 'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', coalesce(v_adj ->> 'reason', 'refused'), 'available', (v_adj ->> 'available')::bigint);
  end if;
  insert into public.admin_coin_deductions (admin_id, user_id, amount_cents, category, reason, reference, session_id, ledger_id)
  values (p_admin, v_user, p_amount, p_category, btrim(p_reason), p_reference, p_session, (v_adj ->> 'ledger_id')::uuid)
  returning id into v_id;
  insert into public.financial_audit_log (actor_id, action, target_type, target_id, reference, details)
  values (p_admin, 'admin_coin_deduction', 'coin_wallet', v_user::text, 'admin-deduct:' || p_reference,
          jsonb_build_object('amount_cents', p_amount, 'deduction_id', v_id, 'ledger_id', v_adj ->> 'ledger_id', 'session_id', p_session, 'category', p_category, 'reason', btrim(p_reason)));
  return jsonb_build_object('ok', true, 'deduction_id', v_id, 'user_id', v_user, 'balance', (v_adj ->> 'balance')::bigint);
end;
$$;

do $$
begin
  execute 'revoke all on function public.admin_deduct_coin_wallet(uuid, uuid, bytea, uuid, bytea, text, bigint, text, text, text) from public, anon, authenticated';
  execute 'grant execute on function public.admin_deduct_coin_wallet(uuid, uuid, bytea, uuid, bytea, text, bigint, text, text, text) to service_role';
end;
$$;
