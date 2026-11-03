-- ═══════════════════════════════════════════════════════════════════════════
--  0319 — Frenz Coin deposits in stablecoins (USDT / USDC), verified by an admin (2026-11-03)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner, 2026-11-03: "make users deposit … through crypto, with the admin approval when verified … so payment can be
-- broader when users globally can't use Flutterwave." The crypto stablecoin rail is global.
--
-- A crypto deposit is an ORDINARY Frenz Coin deposit attempt (ai_topup_attempts, purpose coin_deposit) with provider
-- 'crypto', plus one claim row holding what the member was shown (coin, chain, OUR receiving address, the exact amount)
-- and the transaction hash they paste after sending. No provider API is called: an administrator checks the transaction
-- on the chain's explorer and approves it. Approval calls the EXISTING settle_coin_deposit (0284) — so the admin-set
-- hold, the release, the ledger kind, the notifications, Admin → Payments and the coin accounting are all unchanged.
--
--   ai_topup_attempts_provider_chk, coin_deposits_provider_chk   + 'crypto'
--   crypto_deposit_claims        one row per crypto deposit; a transaction hash can back ONE live claim per chain
--   begin_crypto_deposit         opens the attempt + claim (the same rules, lock, idempotency and suspension checks as
--                                begin_coin_deposit), one open crypto deposit per member, expires the member's stale ones
--   submit_crypto_deposit_tx     the member's transaction hash (their own claim, still open, hash not used elsewhere)
--   review_crypto_deposit        an admin approves (credits through settle_coin_deposit, optionally the amount actually
--                                received) or rejects (with a reason); audited; once
--   expire_crypto_deposits       the sweep: an unpaid claim past its expiry is closed (no hash = nothing was claimed)
--
-- Every function is service-role only. The app checks the member's session, the admin's role, fresh password and dashboard
-- lock (lib/admin/financial-gate.ts) before calling. Run by hand AFTER 0318 (needs 0280, 0284 and 0299).
-- Order matters for the migration runner: plain DDL first, the dollar-quoted functions last. No semicolon inside any quoted string.

alter table public.ai_topup_attempts drop constraint if exists ai_topup_attempts_provider_chk;
alter table public.ai_topup_attempts add constraint ai_topup_attempts_provider_chk check (provider in ('paystack', 'flutterwave', 'bachs', 'crypto')) not valid;
alter table public.ai_topup_attempts validate constraint ai_topup_attempts_provider_chk;
comment on column public.ai_topup_attempts.provider is 'Which payment provider took this attempt: paystack | flutterwave (0271) | crypto (0319, a stablecoin transfer verified by an admin) | bachs (removed 2026-10-17, history only).';

alter table public.coin_deposits drop constraint if exists coin_deposits_provider_chk;
alter table public.coin_deposits add constraint coin_deposits_provider_chk check (provider in ('flutterwave', 'paystack', 'crypto'));

create table if not exists public.crypto_deposit_claims (
  reference     text primary key,
  user_id       uuid not null,
  rail          text not null,
  asset         text not null,
  chain         text not null,
  address       text not null,
  amount_cents  bigint not null,
  tx_hash       text,
  status        text not null default 'awaiting_payment',
  expires_at    timestamptz not null,
  submitted_at  timestamptz,
  credited_cents bigint,
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  review_note   text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint crypto_deposit_claims_asset_chk check (asset in ('USDT', 'USDC')),
  constraint crypto_deposit_claims_chain_chk check (chain in ('TRON', 'BSC', 'ETH', 'POLYGON', 'SOL')),
  constraint crypto_deposit_claims_rail_chk check (rail ~ '^[a-z0-9_]{3,40}$'),
  constraint crypto_deposit_claims_address_chk check (length(address) between 20 and 128),
  constraint crypto_deposit_claims_amount_chk check (amount_cents > 0 and (credited_cents is null or credited_cents > 0)),
  constraint crypto_deposit_claims_status_chk check (status in ('awaiting_payment', 'submitted', 'approved', 'rejected', 'expired')),
  constraint crypto_deposit_claims_tx_chk check (tx_hash is null or tx_hash ~ '^[0-9A-Za-z]{32,128}$'),
  constraint crypto_deposit_claims_submitted_chk check (status not in ('submitted', 'approved') or (tx_hash is not null and submitted_at is not null)),
  constraint crypto_deposit_claims_reviewed_chk check (status not in ('approved', 'rejected') or (reviewed_at is not null)),
  constraint crypto_deposit_claims_approved_chk check ((status = 'approved') = (credited_cents is not null))
);
-- a transaction backs at most ONE live (submitted or approved) claim per chain: two members can't claim the same payment.
-- A rejected claim frees its hash, so the real sender of a transaction someone else tried to claim can still submit it.
create unique index if not exists crypto_deposit_claims_tx_uidx on public.crypto_deposit_claims (chain, tx_hash) where status in ('submitted', 'approved');
create index if not exists crypto_deposit_claims_queue_idx on public.crypto_deposit_claims (status, submitted_at) where status = 'submitted';
create index if not exists crypto_deposit_claims_user_idx on public.crypto_deposit_claims (user_id, created_at desc);
create index if not exists crypto_deposit_claims_expiry_idx on public.crypto_deposit_claims (expires_at) where status = 'awaiting_payment';
alter table public.crypto_deposit_claims enable row level security;
revoke all on public.crypto_deposit_claims from public, anon, authenticated;
grant all on public.crypto_deposit_claims to service_role;
comment on table public.crypto_deposit_claims is 'Frenz Coin deposits in stablecoins (0319): the coin, chain, OUR receiving address and the exact amount the member was shown, the transaction hash they submitted, and the admin review. One row per crypto coin-deposit attempt (same reference). A hash backs one live claim per chain. Service role only. No foreign key to auth.users (history outlives an account, 0278).';

-- Open a crypto deposit: the coin-deposit attempt (provider crypto) and its claim, in one transaction.
create or replace function public.begin_crypto_deposit(
  p_user uuid, p_reference text, p_amount_cents bigint, p_rail text, p_asset text, p_chain text, p_address text,
  p_idempotency text, p_rules jsonb, p_expiry_hours integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_open   record;
  v_expiry integer;
begin
  if p_user is null or coalesce(p_reference, '') !~ '^frenz_coin_dep_cx_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_amount_cents is null or p_amount_cents <= 0
     or coalesce(p_rail, '') !~ '^[a-z0-9_]{3,40}$' or p_asset is null or p_asset not in ('USDT', 'USDC')
     or p_chain is null or p_chain not in ('TRON', 'BSC', 'ETH', 'POLYGON', 'SOL') or length(coalesce(p_address, '')) not between 20 and 128
     or coalesce(p_idempotency, '') !~ '^[A-Za-z0-9_-]{8,80}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  v_expiry := greatest(1, least(168, coalesce(p_expiry_hours, 24)));
  -- the same lock as every coin deposit of this member (begin_coin_deposit): one request at a time
  perform pg_advisory_xact_lock(hashtextextended('frenz:coin_deposit:' || p_user::text, 0));
  select a.reference, a.amount_cents, c.status into v_open
    from public.ai_topup_attempts a left join public.crypto_deposit_claims c on c.reference = a.reference
   where a.user_id = p_user and a.purpose = 'coin_deposit' and a.metadata ->> 'idempotency_key' = p_idempotency;
  if found then
    if v_open.amount_cents <> p_amount_cents then return jsonb_build_object('ok', false, 'reason', 'idempotency_conflict'); end if;
    return jsonb_build_object('ok', false, 'reason', 'existing', 'reference', v_open.reference, 'status', v_open.status);
  end if;
  if not public.coin_deposit_rules_ok(p_rules) then return jsonb_build_object('ok', false, 'reason', 'rules_invalid'); end if;
  if not (p_rules ->> 'enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'disabled'); end if;
  if p_amount_cents < (p_rules ->> 'minCents')::bigint or p_amount_cents > (p_rules ->> 'maxCents')::bigint then
    return jsonb_build_object('ok', false, 'reason', 'amount_out_of_range', 'min', (p_rules ->> 'minCents')::bigint, 'max', (p_rules ->> 'maxCents')::bigint);
  end if;
  if exists (select 1 from public.profiles where id = p_user and is_suspended) then return jsonb_build_object('ok', false, 'reason', 'suspended'); end if;
  -- the member's own unpaid claims past their expiry are closed first (nothing was claimed on them)
  perform public.expire_crypto_deposits(p_user);
  -- one open crypto deposit per member: waiting for their payment, or waiting for an admin
  select reference, status into v_open from public.crypto_deposit_claims
   where user_id = p_user and status in ('awaiting_payment', 'submitted') order by created_at desc limit 1;
  if found then return jsonb_build_object('ok', false, 'reason', 'open', 'reference', v_open.reference, 'status', v_open.status); end if;
  insert into public.ai_topup_attempts (reference, user_id, provider, purpose, status, amount_cents, currency, provider_amount, provider_currency, metadata)
  values (p_reference, p_user, 'crypto', 'coin_deposit', 'pending', p_amount_cents, 'USD', p_amount_cents, p_asset,
          jsonb_build_object('idempotency_key', p_idempotency, 'coin', jsonb_build_object('holdHours', (p_rules ->> 'holdHours')::int, 'rules', p_rules),
                             'crypto', jsonb_build_object('rail', p_rail, 'asset', p_asset, 'chain', p_chain, 'address', p_address)));
  insert into public.crypto_deposit_claims (reference, user_id, rail, asset, chain, address, amount_cents, expires_at)
  values (p_reference, p_user, p_rail, p_asset, p_chain, p_address, p_amount_cents, now() + make_interval(hours => v_expiry));
  return jsonb_build_object('ok', true, 'reference', p_reference, 'expires_at', now() + make_interval(hours => v_expiry), 'hold_hours', (p_rules ->> 'holdHours')::int);
end;
$$;

-- The member's transaction hash for their own open claim. The app validates the hash for the chain and normalises it.
create or replace function public.submit_crypto_deposit_tx(p_user uuid, p_reference text, p_tx_hash text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c public.crypto_deposit_claims%rowtype;
begin
  if p_user is null or coalesce(p_reference, '') = '' or coalesce(p_tx_hash, '') !~ '^[0-9A-Za-z]{32,128}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into v_c from public.crypto_deposit_claims where reference = p_reference for update;
  if v_c.reference is null or v_c.user_id <> p_user then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_c.status = 'submitted' and v_c.tx_hash = p_tx_hash then return jsonb_build_object('ok', true, 'duplicate', true, 'status', v_c.status); end if;
  -- the hash can be corrected while the admin hasn't decided yet; never after
  if v_c.status not in ('awaiting_payment', 'submitted') then return jsonb_build_object('ok', false, 'reason', 'not_open', 'status', v_c.status); end if;
  if v_c.status = 'awaiting_payment' and v_c.expires_at <= now() then
    perform public.expire_crypto_deposits(p_user);
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  begin
    update public.crypto_deposit_claims set tx_hash = p_tx_hash, status = 'submitted', submitted_at = now(), updated_at = now() where reference = p_reference;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'tx_used');
  end;
  update public.ai_topup_attempts set status = 'verification_required', status_reason = 'crypto deposit waiting for an admin to check the transaction', updated_at = now()
   where reference = p_reference and status in ('pending', 'verification_required');
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('crypto_deposit_submitted', 'coin_deposit', p_user::text, p_reference, jsonb_build_object('chain', v_c.chain, 'asset', v_c.asset, 'amount_cents', v_c.amount_cents, 'tx_hash', p_tx_hash));
  return jsonb_build_object('ok', true, 'status', 'submitted');
end;
$$;

-- An administrator's decision on a submitted claim. Approve → settle_coin_deposit (the hold, the ledger, the release);
-- p_credited_cents is the amount actually received (on-chain), the requested amount when null. Reject needs a reason.
create or replace function public.review_crypto_deposit(p_reference text, p_admin uuid, p_approve boolean, p_credited_cents bigint, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c       public.crypto_deposit_claims%rowtype;
  v_a       public.ai_topup_attempts%rowtype;
  v_credit  bigint;
  v_max     bigint;
  v_settled jsonb;
begin
  if coalesce(p_reference, '') = '' or p_admin is null or p_approve is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_c from public.crypto_deposit_claims where reference = p_reference for update;
  if v_c.reference is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_c.status = 'approved' and p_approve then return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'approved', 'credited', v_c.credited_cents); end if;
  if v_c.status = 'rejected' and not p_approve then return jsonb_build_object('ok', true, 'duplicate', true, 'status', 'rejected'); end if;
  if v_c.status <> 'submitted' then return jsonb_build_object('ok', false, 'reason', 'not_reviewable', 'status', v_c.status); end if;

  if not p_approve then
    if length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
    update public.crypto_deposit_claims set status = 'rejected', reviewed_by = p_admin, reviewed_at = now(), review_note = left(btrim(p_note), 500), updated_at = now() where reference = p_reference;
    update public.ai_topup_attempts set status = 'failed', status_reason = left('crypto deposit rejected: ' || btrim(p_note), 300), updated_at = now() where reference = p_reference;
    insert into public.financial_audit_log (action, actor_id, target_type, target_id, reference, details)
    values ('crypto_deposit_rejected', p_admin, 'coin_deposit', v_c.user_id::text, p_reference, jsonb_build_object('chain', v_c.chain, 'tx_hash', v_c.tx_hash, 'amount_cents', v_c.amount_cents, 'note', left(btrim(p_note), 500)));
    return jsonb_build_object('ok', true, 'status', 'rejected', 'user_id', v_c.user_id);
  end if;

  select * into v_a from public.ai_topup_attempts where reference = p_reference for update;
  if v_a.reference is null or v_a.provider <> 'crypto' or v_a.purpose <> 'coin_deposit' then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_credit := coalesce(p_credited_cents, v_c.amount_cents);
  v_max := coalesce((v_a.metadata -> 'coin' -> 'rules' ->> 'maxCents')::bigint, v_c.amount_cents);
  if v_credit <= 0 or v_credit > greatest(v_max, v_c.amount_cents) then return jsonb_build_object('ok', false, 'reason', 'amount_out_of_range', 'max', greatest(v_max, v_c.amount_cents)); end if;
  if v_credit <> v_c.amount_cents then
    -- the admin saw a different amount arrive on-chain (an exchange took a fee, the member sent more): the attempt is
    -- re-stated to what was received BEFORE settling, so settle_coin_deposit's exact-amount rule still holds
    if length(btrim(coalesce(p_note, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
    update public.ai_topup_attempts set amount_cents = v_credit, provider_amount = v_credit, updated_at = now() where reference = p_reference;
    insert into public.financial_audit_log (action, actor_id, target_type, target_id, reference, details)
    values ('crypto_deposit_amount_adjusted', p_admin, 'coin_deposit', v_c.user_id::text, p_reference, jsonb_build_object('requested_cents', v_c.amount_cents, 'received_cents', v_credit, 'note', left(btrim(p_note), 500)));
  end if;
  v_settled := public.settle_coin_deposit(p_reference, v_c.tx_hash, v_credit, v_c.asset);
  if coalesce((v_settled ->> 'ok')::boolean, false) is not true then
    -- nothing was credited: the whole decision rolls back with the error, the claim stays submitted
    raise exception 'crypto deposit % could not settle: %', p_reference, coalesce(v_settled ->> 'reason', 'unknown');
  end if;
  update public.crypto_deposit_claims set status = 'approved', credited_cents = v_credit, reviewed_by = p_admin, reviewed_at = now(),
         review_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), updated_at = now()
   where reference = p_reference;
  insert into public.financial_audit_log (action, actor_id, target_type, target_id, reference, details)
  values ('crypto_deposit_approved', p_admin, 'coin_deposit', v_c.user_id::text, p_reference, jsonb_build_object('chain', v_c.chain, 'asset', v_c.asset, 'tx_hash', v_c.tx_hash, 'credited_cents', v_credit, 'release_at', v_settled -> 'release_at'));
  return jsonb_build_object('ok', true, 'status', 'approved', 'user_id', v_c.user_id, 'credited', v_credit, 'release_at', v_settled -> 'release_at', 'hold_hours', v_settled -> 'hold_hours');
end;
$$;

-- Close unpaid claims past their expiry (one member, or everyone when p_user is null). A claim with a hash is never expired.
create or replace function public.expire_crypto_deposits(p_user uuid default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  with gone as (
    update public.crypto_deposit_claims set status = 'expired', updated_at = now()
     where status = 'awaiting_payment' and tx_hash is null and expires_at <= now() and (p_user is null or user_id = p_user)
    returning reference
  ), closed as (
    update public.ai_topup_attempts a set status = 'failed', status_reason = 'crypto deposit expired before a transaction was submitted', updated_at = now()
      from gone where a.reference = gone.reference and a.status in ('pending', 'verification_required')
    returning a.reference
  )
  select count(*) into v_n from gone;
  return v_n;
end;
$$;

revoke all on function public.begin_crypto_deposit(uuid, text, bigint, text, text, text, text, text, jsonb, integer) from public, anon, authenticated;
revoke all on function public.submit_crypto_deposit_tx(uuid, text, text) from public, anon, authenticated;
revoke all on function public.review_crypto_deposit(text, uuid, boolean, bigint, text) from public, anon, authenticated;
revoke all on function public.expire_crypto_deposits(uuid) from public, anon, authenticated;
grant execute on function public.begin_crypto_deposit(uuid, text, bigint, text, text, text, text, text, jsonb, integer) to service_role;
grant execute on function public.submit_crypto_deposit_tx(uuid, text, text) to service_role;
grant execute on function public.review_crypto_deposit(text, uuid, boolean, bigint, text) to service_role;
grant execute on function public.expire_crypto_deposits(uuid) to service_role;
