-- ═══════════════════════════════════════════════════════════════════════════
--  0318 — Exclusive affiliate programme: functions and the SUB purchase trigger (2026-11-01)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Run AFTER 0317. Owner decisions D1–D7 (2026-11-01):
--   D1 both: a permanent link to the affiliate's OWN Exclusive, and links for other creators who opted in.
--   D2 the SUB balance (sub_balances / sub_ledger), new kinds 'affiliate_commission' / 'affiliate_reversal'.
--      A member with no Exclusive page gets a sub_balances row like anyone else and withdraws through the
--      existing request_sub_withdrawal. Never AI credits, never Frenz Coin.
--   D3 basis price_cents by default (10% of price = the whole 10% buyer fee at today's setting); the admin may pick
--      'platform_fee' (fee_cents) or 'fixed' (USD cents), globally or per affiliate.
--   D4 pending for 14 calendar days from payment (holdDays), then available, then paid into the SUB balance (debt
--      first, as release_sub_earnings does). A reversal after that takes it from available, the rest becomes debt.
--   D5 last click wins within 30 days (attributionDays) until the first settled purchase; then the (subscriber,
--      creator) pair belongs to that affiliate for good. Each creator is a separate pair.
--   D6 anyone may apply; an admin approves; suspension and restriction still apply.
--   D7 the FIRST settled purchase of a pair only (a 3 / 6 / 12-month bundle is ONE purchase); the admin may turn on
--      commissions for later purchases (subsequentPurchases).
--
-- ── How it hangs off the SUB lifecycle (nothing there is rewritten) ─────────
--   An AFTER UPDATE OF status trigger on sub_purchases:
--     initiated / failed -> paid           xaff_on_purchase_paid      (settle_sub_purchase, 0247)
--     paid -> refunded / disputed / reversed xaff_on_purchase_reversed (reverse_sub_purchase, 0247)
--     disputed -> paid                     xaff_on_purchase_restored  (restore_disputed_sub_purchase, 0254)
--   It runs in the SAME transaction as the payment, under the purchase row lock settle / reverse already hold.
--   It reads the purchase and NEVER writes sub_purchases, creator_memberships, the creator's sub_balances row or
--   any price / fee / total column. An error inside it is caught: the payment goes on exactly as before, the step is
--   written to exclusive_affiliate_retry, and the 10-minute sweep (xaff_release) finishes it.
--
-- ── Money (all USD cents, integers) ────────────────────────────────────────
--   commission = floor(base * rate_bp / 10000), or the fixed amount. It is a platform expense recorded beside the
--   payment: the creator still earns price_cents, the buyer still pays price + fee, the platform's fee_cents and every
--   withdrawal fee are unchanged. On the affiliate's sub_balances row lifetime_cents (subscription earnings) is never
--   touched, so for an affiliate:  pending + available + held + withdrawn - debt = lifetime + sum of affiliate ledger rows.
--
-- ── Lock order (no deadlock between the trigger and the sweep) ─────────────
--   affiliate's sub_balances row FIRST, then the commission row. A rare cross-creator deadlock between two reversals is
--   caught by the trigger and retried by the sweep.
--
-- Every function: security definer, search_path pinned, EXECUTE revoked from public / anon / authenticated, granted to
-- service_role only. Additive and re-runnable (create or replace, drop trigger if exists).
-- No semicolon inside any quoted string. Every dollar-quoted block is at the end.

-- ═════════════════════════════════════════════════════════════════════════════
--  EVERY DOLLAR-QUOTED BLOCK FROM HERE DOWN.
-- ═════════════════════════════════════════════════════════════════════════════

-- a whole number from a jsonb settings object, clamped, or the default for anything malformed
create or replace function public.xaff_int(p jsonb, p_key text, p_default integer, p_min integer, p_max integer) returns integer
language plpgsql immutable set search_path = public as $$
declare
  v numeric;
begin
  if p is null or jsonb_typeof(p -> p_key) is distinct from 'number' then return p_default; end if;
  v := floor((p ->> p_key)::numeric);
  if v < p_min then return p_min; end if;
  if v > p_max then return p_max; end if;
  return v::integer;
exception when others then
  return p_default;
end;
$$;

-- frenzRewards.exclusiveAffiliate with every default (mirrors lib/exclusive-affiliate/config.ts EXCLUSIVE_AFFILIATE_DEFAULTS)
create or replace function public.xaff_config() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  begin
    select value -> 'frenzRewards' -> 'exclusiveAffiliate' into v from public.settings where key = 'landing';
  exception when others then
    v := null;
  end;
  if v is null or jsonb_typeof(v) <> 'object' then v := '{}'::jsonb; end if;
  return jsonb_build_object(
    'enabled', case when jsonb_typeof(v -> 'enabled') = 'boolean' then (v ->> 'enabled')::boolean else true end,
    'rateBp', public.xaff_int(v, 'rateBp', 1000, 0, 5000),
    'basis', case when v ->> 'basis' in ('price', 'platform_fee', 'fixed') then v ->> 'basis' else 'price' end,
    'fixedCents', public.xaff_int(v, 'fixedCents', 0, 0, 100000),
    'subsequentPurchases', case when jsonb_typeof(v -> 'subsequentPurchases') = 'boolean' then (v ->> 'subsequentPurchases')::boolean else false end,
    'attributionDays', public.xaff_int(v, 'attributionDays', 30, 1, 365),
    'holdDays', public.xaff_int(v, 'holdDays', 14, 0, 365),
    'minTransactionCents', public.xaff_int(v, 'minTransactionCents', 0, 0, 100000000),
    'payoutMinCents', public.xaff_int(v, 'payoutMinCents', 0, 0, 10000000),
    'burstPerHour', public.xaff_int(v, 'burstPerHour', 5, 1, 1000)
  );
end;
$$;

-- an 8-character referral code, letters and digits that can't be misread (no i l o 0 1)
create or replace function public.xaff_new_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  v_alpha text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_hex   text;
  v_code  text;
begin
  for attempt in 1..25 loop
    v_hex := md5(gen_random_uuid()::text || clock_timestamp()::text || random()::text);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alpha, 1 + (('x' || substr(v_hex, i * 2 + 1, 2))::bit(8)::integer % length(v_alpha)), 1);
    end loop;
    if not exists (select 1 from public.exclusive_affiliates where code = v_code) then return v_code; end if;
  end loop;
  raise exception 'xaff: no free referral code';
end;
$$;

-- the referral code is immutable once issued (spec C)
create or replace function public.xaff_code_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.code is not null and new.code is distinct from old.code then
    raise exception 'xaff: a referral code never changes';
  end if;
  return new;
end;
$$;

-- a member applies (D6: anyone not suspended). One row per member: a pending, approved or suspended member cannot
-- apply again. A rejected member may re-apply.
create or replace function public.xaff_apply(p_user uuid, p_channels text, p_audience text, p_pitch text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v public.exclusive_affiliates%rowtype;
begin
  if p_user is null or coalesce(trim(p_channels), '') = '' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if exists (select 1 from public.profiles where id = p_user and coalesce(is_suspended, false)) then
    return jsonb_build_object('ok', false, 'reason', 'suspended_account');
  end if;
  select * into v from public.exclusive_affiliates where user_id = p_user for update;
  if v.user_id is null then
    insert into public.exclusive_affiliates (user_id, status, promo_channels, audience, pitch)
    values (p_user, 'pending', left(trim(p_channels), 300), nullif(left(trim(coalesce(p_audience, '')), 120), ''), nullif(left(trim(coalesce(p_pitch, '')), 1000), ''))
    on conflict (user_id) do nothing
    returning * into v;
    if v.user_id is null then return jsonb_build_object('ok', false, 'reason', 'pending'); end if;
    insert into public.financial_audit_log (actor_id, action, target_type, target_id, details)
    values (p_user, 'xaff_application_submitted', 'exclusive_affiliate', p_user::text, jsonb_build_object('applications', 1));
    return jsonb_build_object('ok', true, 'status', 'pending', 'reapplied', false);
  end if;
  if v.status <> 'rejected' then return jsonb_build_object('ok', false, 'reason', v.status); end if;
  update public.exclusive_affiliates
     set status = 'pending', promo_channels = left(trim(p_channels), 300), audience = nullif(left(trim(coalesce(p_audience, '')), 120), ''),
         pitch = nullif(left(trim(coalesce(p_pitch, '')), 1000), ''), terms_accepted_at = now(), rejection_reason = null,
         applied_at = now(), decided_at = null, decided_by = null, applications = applications + 1, updated_at = now()
   where user_id = p_user returning * into v;
  insert into public.financial_audit_log (actor_id, action, target_type, target_id, details)
  values (p_user, 'xaff_application_submitted', 'exclusive_affiliate', p_user::text, jsonb_build_object('applications', v.applications));
  return jsonb_build_object('ok', true, 'status', 'pending', 'reapplied', true);
end;
$$;

-- an administrator decides: approve (issues the permanent code), reject (a reason), suspend (a reason), reactivate.
-- The route checks the admin session (requireAdminApi); this function trusts only the service role.
create or replace function public.xaff_admin_decide(p_user uuid, p_action text, p_admin uuid, p_reason text, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v    public.exclusive_affiliates%rowtype;
  v_to text;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 500), '');
begin
  if p_user is null or p_admin is null or p_action not in ('approve', 'reject', 'suspend', 'reactivate') then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into v from public.exclusive_affiliates where user_id = p_user for update;
  if v.user_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_to := case p_action when 'approve' then 'approved' when 'reject' then 'rejected' when 'suspend' then 'suspended' else 'approved' end;
  if v.status = v_to and not (p_action = 'reactivate' and v.status <> 'approved') then
    if p_note is not null then
      update public.exclusive_affiliates set admin_note = nullif(left(trim(p_note), 1000), ''), updated_at = now() where user_id = p_user;
    end if;
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', v.status, 'code', v.code);
  end if;
  if (p_action = 'approve' and v.status not in ('pending', 'rejected'))
     or (p_action = 'reject' and v.status <> 'pending')
     or (p_action = 'suspend' and v.status <> 'approved')
     or (p_action = 'reactivate' and v.status <> 'suspended') then
    return jsonb_build_object('ok', false, 'reason', 'not_allowed', 'status', v.status);
  end if;
  if p_action in ('reject', 'suspend') and v_reason is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  update public.exclusive_affiliates
     set status = v_to,
         code = case when p_action = 'approve' then coalesce(code, public.xaff_new_code()) else code end,
         approved_at = case when p_action = 'approve' then coalesce(approved_at, now()) else approved_at end,
         rejection_reason = case when p_action = 'reject' then v_reason when p_action = 'approve' then null else rejection_reason end,
         suspension_reason = case when p_action = 'suspend' then v_reason when p_action in ('reactivate', 'approve') then null else suspension_reason end,
         suspended_at = case when p_action = 'suspend' then now() when p_action = 'reactivate' then null else suspended_at end,
         admin_note = case when p_note is null then admin_note else nullif(left(trim(p_note), 1000), '') end,
         decided_at = now(), decided_by = p_admin, updated_at = now()
   where user_id = p_user returning * into v;
  insert into public.financial_audit_log (actor_id, action, target_type, target_id, details)
  values (p_admin, 'xaff_' || p_action, 'exclusive_affiliate', p_user::text, jsonb_build_object('status', v.status, 'reason', v_reason));
  return jsonb_build_object('ok', true, 'status', v.status, 'code', v.code);
end;
$$;

-- an administrator sets (or clears with nulls) one affiliate's own rate, basis and fixed amount
create or replace function public.xaff_admin_set_terms(p_user uuid, p_rate_bp integer, p_basis text, p_fixed_cents integer, p_admin uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v public.exclusive_affiliates%rowtype;
begin
  if p_user is null or p_admin is null
     or (p_rate_bp is not null and (p_rate_bp < 0 or p_rate_bp > 5000))
     or (p_basis is not null and p_basis not in ('price', 'platform_fee', 'fixed'))
     or (p_fixed_cents is not null and (p_fixed_cents < 0 or p_fixed_cents > 100000)) then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  update public.exclusive_affiliates set rate_bp = p_rate_bp, basis = p_basis, fixed_cents = p_fixed_cents, updated_at = now()
   where user_id = p_user returning * into v;
  if v.user_id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  insert into public.financial_audit_log (actor_id, action, target_type, target_id, details)
  values (p_admin, 'xaff_terms_set', 'exclusive_affiliate', p_user::text, jsonb_build_object('rate_bp', p_rate_bp, 'basis', p_basis, 'fixed_cents', p_fixed_cents));
  return jsonb_build_object('ok', true);
end;
$$;

-- a click on a link becomes an attribution for a signed-in visitor. Last click wins while the pair is OPEN; a
-- CONVERTED pair never moves (D5). Self-referral and the creator themselves are refused.
create or replace function public.xaff_attribute(p_subscriber uuid, p_click uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c   public.exclusive_affiliate_clicks%rowtype;
  v_cfg jsonb := public.xaff_config();
  v_exp timestamptz;
  v_r   public.exclusive_affiliate_attributions%rowtype;
begin
  if p_subscriber is null or p_click is null then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_c from public.exclusive_affiliate_clicks where id = p_click;
  if v_c.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  v_exp := v_c.created_at + make_interval(days => (v_cfg ->> 'attributionDays')::integer);
  if v_exp < now() then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  if p_subscriber = v_c.affiliate_id then return jsonb_build_object('ok', false, 'reason', 'self_referral'); end if;
  if p_subscriber = v_c.creator_id then return jsonb_build_object('ok', false, 'reason', 'creator_self'); end if;
  if not exists (select 1 from public.exclusive_affiliates where user_id = v_c.affiliate_id and status = 'approved') then
    return jsonb_build_object('ok', false, 'reason', 'inactive');
  end if;
  update public.exclusive_affiliate_clicks set visitor_id = coalesce(visitor_id, p_subscriber), claimed_at = coalesce(claimed_at, now()) where id = v_c.id;
  insert into public.exclusive_affiliate_attributions (subscriber_id, creator_id, affiliate_id, link_kind, click_id, first_click_at, last_click_at, expires_at)
  values (p_subscriber, v_c.creator_id, v_c.affiliate_id, v_c.link_kind, v_c.id, v_c.created_at, v_c.created_at, v_exp)
  on conflict (subscriber_id, creator_id) do update
     set affiliate_id = excluded.affiliate_id, link_kind = excluded.link_kind, click_id = excluded.click_id,
         first_click_at = least(public.exclusive_affiliate_attributions.first_click_at, excluded.first_click_at),
         last_click_at = excluded.last_click_at, expires_at = excluded.expires_at, updated_at = now()
   where public.exclusive_affiliate_attributions.status = 'open'
     and excluded.last_click_at >= public.exclusive_affiliate_attributions.last_click_at
  returning * into v_r;
  if v_r.id is null then
    select * into v_r from public.exclusive_affiliate_attributions where subscriber_id = p_subscriber and creator_id = v_c.creator_id;
    return jsonb_build_object('ok', true, 'changed', false, 'status', v_r.status, 'locked', v_r.status = 'converted');
  end if;
  return jsonb_build_object('ok', true, 'changed', true, 'status', v_r.status, 'creator_id', v_c.creator_id);
end;
$$;

-- GET /x/<code>[/<creator>]: a valid click is recorded (never before approval, never for a suspended affiliate, never
-- for a creator who has not opted in), and attributed at once when the visitor is signed in. An affiliate's own clicks
-- are not counted.
create or replace function public.xaff_record_click(p_code text, p_creator uuid, p_visitor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg     jsonb := public.xaff_config();
  v_a       public.exclusive_affiliates%rowtype;
  v_creator uuid;
  v_kind    text;
  v_id      uuid;
  v_att     jsonb := null;
begin
  if not (v_cfg ->> 'enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  if p_code is null or p_code !~ '^[a-hj-km-np-z2-9]{8}$' then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  select * into v_a from public.exclusive_affiliates where code = p_code;
  if v_a.user_id is null or v_a.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'inactive'); end if;
  if exists (select 1 from public.profiles where id = v_a.user_id and coalesce(is_suspended, false)) then
    return jsonb_build_object('ok', false, 'reason', 'inactive');
  end if;
  v_creator := coalesce(p_creator, v_a.user_id);
  v_kind := case when v_creator = v_a.user_id then 'own' else 'creator' end;
  if v_kind = 'creator' and not exists (select 1 from public.exclusive_affiliate_creator_optins where creator_id = v_creator and opted_in) then
    return jsonb_build_object('ok', false, 'reason', 'creator_not_opted_in', 'creator_id', v_creator);
  end if;
  if p_visitor is not null and p_visitor = v_a.user_id then
    return jsonb_build_object('ok', true, 'self', true, 'affiliate_id', v_a.user_id, 'creator_id', v_creator, 'link_kind', v_kind);
  end if;
  insert into public.exclusive_affiliate_clicks (affiliate_id, creator_id, link_kind) values (v_a.user_id, v_creator, v_kind) returning id into v_id;
  if p_visitor is not null then v_att := public.xaff_attribute(p_visitor, v_id); end if;
  return jsonb_build_object('ok', true, 'click_id', v_id, 'affiliate_id', v_a.user_id, 'creator_id', v_creator, 'link_kind', v_kind, 'attribution', v_att);
end;
$$;

-- a settled purchase (status just became 'paid'). Decides the commission, records it pending, converts the pair.
create or replace function public.xaff_on_purchase_paid(p_purchase uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_p      public.sub_purchases%rowtype;
  v_cfg    jsonb;
  v_at     public.exclusive_affiliate_attributions%rowtype;
  v_a      public.exclusive_affiliates%rowtype;
  v_kind   text;
  v_basis  text;
  v_rate   integer;
  v_fixed  integer;
  v_base   bigint;
  v_amt    bigint;
  v_id     uuid;
  v_hold   text := null;
  v_review boolean := false;
  v_prior  boolean;
begin
  select * into v_p from public.sub_purchases where id = p_purchase;
  if v_p.id is null or v_p.status <> 'paid' then return jsonb_build_object('ok', true, 'skipped', 'not_paid'); end if;
  if exists (select 1 from public.exclusive_affiliate_commissions where purchase_id = v_p.id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  v_cfg := public.xaff_config();
  if not (v_cfg ->> 'enabled')::boolean then return jsonb_build_object('ok', true, 'skipped', 'off'); end if;
  -- the pair's attribution, locked: two purchases of one pair settling together are decided one after the other
  select * into v_at from public.exclusive_affiliate_attributions where subscriber_id = v_p.subscriber_id and creator_id = v_p.creator_id for update;
  if v_at.id is null then return jsonb_build_object('ok', true, 'skipped', 'no_attribution'); end if;
  if exists (select 1 from public.exclusive_affiliate_commissions where purchase_id = v_p.id) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  select * into v_a from public.exclusive_affiliates where user_id = v_at.affiliate_id;
  if v_a.user_id is null or v_a.status not in ('approved', 'suspended') then return jsonb_build_object('ok', true, 'skipped', 'affiliate_inactive'); end if;

  if v_at.status = 'converted' and v_at.converted_purchase_id is distinct from v_p.id then
    -- D5: an established pair keeps its affiliate. D7: a later purchase earns only when the admin allows it.
    if not (v_cfg ->> 'subsequentPurchases')::boolean then return jsonb_build_object('ok', true, 'skipped', 'subsequent_off'); end if;
    v_kind := 'subsequent';
  elsif v_at.status = 'converted' then
    v_kind := 'first';
  else
    -- D7: the FIRST successful purchase of this pair. A member already paid up with this creator is not a referral.
    v_prior := exists (select 1 from public.sub_purchases o where o.subscriber_id = v_p.subscriber_id and o.creator_id = v_p.creator_id and o.id <> v_p.id and o.status = 'paid' and o.paid_at <= v_p.paid_at);
    if v_prior then return jsonb_build_object('ok', true, 'skipped', 'existing_subscriber'); end if;
    -- D5: the click was within the window when the checkout started (persisted before checkout, spec F)
    if v_p.created_at > v_at.expires_at then return jsonb_build_object('ok', true, 'skipped', 'expired'); end if;
    if v_at.link_kind = 'creator' and not exists (select 1 from public.exclusive_affiliate_creator_optins where creator_id = v_p.creator_id and opted_in) then
      return jsonb_build_object('ok', true, 'skipped', 'creator_not_opted_in');
    end if;
    update public.exclusive_affiliate_attributions
       set status = 'converted', converted_purchase_id = v_p.id, converted_at = now(), updated_at = now()
     where id = v_at.id;
    v_kind := 'first';
  end if;

  if v_p.price_cents < (v_cfg ->> 'minTransactionCents')::bigint then return jsonb_build_object('ok', true, 'skipped', 'below_minimum'); end if;
  v_basis := coalesce(v_a.basis, v_cfg ->> 'basis');
  v_rate := coalesce(v_a.rate_bp, (v_cfg ->> 'rateBp')::integer);
  v_fixed := coalesce(v_a.fixed_cents, (v_cfg ->> 'fixedCents')::integer);
  v_base := case v_basis when 'platform_fee' then v_p.fee_cents else v_p.price_cents end;
  v_amt := case when v_basis = 'fixed' then v_fixed::bigint else (v_base * v_rate) / 10000 end;
  if v_amt <= 0 then return jsonb_build_object('ok', true, 'skipped', 'zero'); end if;

  -- account and fraud checks HOLD a commission for an administrator; they never touch the payment
  if v_a.status = 'suspended' then v_hold := 'affiliate_suspended'; end if;
  if exists (select 1 from public.profiles where id = v_a.user_id and coalesce(is_suspended, false))
     or exists (select 1 from public.reward_profiles where user_id = v_a.user_id and coalesce(restricted, false)) then
    v_hold := 'account_restricted';
  end if;
  if (select count(*) from public.exclusive_affiliate_commissions where affiliate_id = v_a.user_id and created_at > now() - interval '1 hour') >= (v_cfg ->> 'burstPerHour')::integer then
    v_review := true;
  end if;

  insert into public.exclusive_affiliate_commissions (
    affiliate_id, creator_id, subscriber_id, purchase_id, attribution_id, purchase_kind, link_kind, price_cents, buyer_fee_cents, months,
    basis, rate_bp, fixed_cents, base_cents, commission_cents, status, hold_reason, under_review, release_at)
  values (
    v_a.user_id, v_p.creator_id, v_p.subscriber_id, v_p.id, v_at.id, v_kind, v_at.link_kind, v_p.price_cents, v_p.fee_cents, coalesce(v_p.months, 1),
    v_basis, case when v_basis = 'fixed' then null else v_rate end, case when v_basis = 'fixed' then v_fixed else null end, v_base, v_amt,
    'pending', v_hold, v_review, coalesce(v_p.paid_at, now()) + make_interval(days => (v_cfg ->> 'holdDays')::integer))
  on conflict (purchase_id) do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('ok', true, 'duplicate', true); end if;

  if v_review then
    insert into public.exclusive_affiliate_flags (affiliate_id, commission_id, purchase_id, kind, severity, details)
    values (v_a.user_id, v_id, v_p.id, 'burst', 'hold', jsonb_build_object('per_hour', (v_cfg ->> 'burstPerHour')::integer))
    on conflict (commission_id, kind) where commission_id is not null do nothing;
  end if;
  if v_hold is not null then
    insert into public.exclusive_affiliate_flags (affiliate_id, commission_id, purchase_id, kind, severity, details)
    values (v_a.user_id, v_id, v_p.id, case when v_hold = 'affiliate_suspended' then 'affiliate_not_active' else 'account_restricted' end, 'hold', '{}'::jsonb)
    on conflict (commission_id, kind) where commission_id is not null do nothing;
  end if;
  begin
    if exists (select 1 from public.profiles where id = v_p.subscriber_id and created_at > coalesce(v_p.paid_at, now()) - interval '1 day') then
      insert into public.exclusive_affiliate_flags (affiliate_id, commission_id, purchase_id, kind, severity, details)
      values (v_a.user_id, v_id, v_p.id, 'new_subscriber_account', 'info', '{}'::jsonb)
      on conflict (commission_id, kind) where commission_id is not null do nothing;
    end if;
  exception when others then
    null;
  end;
  insert into public.financial_audit_log (action, target_type, target_id, reference, details)
  values ('xaff_commission_pending', 'exclusive_affiliate_commission', v_id::text, v_p.reference,
          jsonb_build_object('purchase_id', v_p.id, 'affiliate_id', v_a.user_id, 'creator_id', v_p.creator_id, 'kind', v_kind, 'basis', v_basis, 'rate_bp', v_rate, 'base_cents', v_base, 'commission_cents', v_amt, 'hold', v_hold, 'review', v_review));
  return jsonb_build_object('ok', true, 'commission_id', v_id, 'commission_cents', v_amt, 'kind', v_kind);
end;
$$;

-- a refund, a chargeback, a payment reversal (from the purchase) or an administrator's reversal of the commission.
-- Not yet paid into the balance: it is simply reversed. Already paid: taken back from available, the rest is debt
-- that the next SUB money settles (the existing mechanism). A payment refund reopens the pair it converted.
create or replace function public.xaff_on_purchase_reversed(p_purchase uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_aff  uuid;
  v_c    public.exclusive_affiliate_commissions%rowtype;
  v_b    public.sub_balances%rowtype;
  v_take bigint := 0;
  v_amt  bigint := 0;
  v_was  text;
begin
  if p_purchase is null or p_reason not in ('refunded', 'disputed', 'reversed', 'admin') then return jsonb_build_object('ok', false, 'reason', 'invalid'); end if;
  if p_reason <> 'admin' then
    update public.exclusive_affiliate_attributions
       set status = 'open', converted_purchase_id = null, converted_at = null, updated_at = now()
     where converted_purchase_id = p_purchase and status = 'converted';
  end if;
  select affiliate_id into v_aff from public.exclusive_affiliate_commissions where purchase_id = p_purchase;
  if v_aff is null then return jsonb_build_object('ok', true, 'skipped', 'no_commission'); end if;
  -- lock order: the affiliate's balance row, then the commission
  insert into public.sub_balances (creator_id) values (v_aff) on conflict (creator_id) do nothing;
  select * into v_b from public.sub_balances where creator_id = v_aff for update;
  select * into v_c from public.exclusive_affiliate_commissions where purchase_id = p_purchase for update;
  if v_c.status in ('reversed', 'cancelled') then return jsonb_build_object('ok', true, 'duplicate', true, 'status', v_c.status); end if;
  v_was := v_c.status;
  if v_c.status = 'paid' then
    v_amt := v_c.commission_cents;
    v_take := least(v_b.available_cents, v_amt);
    update public.sub_balances
       set available_cents = available_cents - v_take, debt_cents = debt_cents + (v_amt - v_take), updated_at = now()
     where creator_id = v_aff returning * into v_b;
    insert into public.sub_ledger (creator_id, kind, amount_cents, pending_after, available_after, reference, note)
    values (v_aff, 'affiliate_reversal', -v_amt, v_b.pending_cents, v_b.available_cents, 'xaff:' || v_c.id::text || ':' || v_c.credit_seq::text,
            'Affiliate commission reversed (' || p_reason || ')');
  end if;
  update public.exclusive_affiliate_commissions
     set status = 'reversed', reversed_at = now(), reversal_reason = p_reason, clawed_cents = v_take, debt_cents = v_amt - v_take, updated_at = now()
   where id = v_c.id;
  if p_reason <> 'admin' and v_c.created_at > now() - interval '3 days' then
    insert into public.exclusive_affiliate_flags (affiliate_id, commission_id, purchase_id, kind, severity, details)
    values (v_aff, v_c.id, p_purchase, 'quick_reversal', 'info', jsonb_build_object('reason', p_reason))
    on conflict (commission_id, kind) where commission_id is not null do nothing;
  end if;
  insert into public.financial_audit_log (action, target_type, target_id, details)
  values ('xaff_commission_reversed', 'exclusive_affiliate_commission', v_c.id::text,
          jsonb_build_object('purchase_id', p_purchase, 'affiliate_id', v_aff, 'reason', p_reason, 'was', v_was, 'commission_cents', v_c.commission_cents, 'clawed_cents', v_take, 'debt_cents', v_amt - v_take));
  return jsonb_build_object('ok', true, 'was', v_was, 'clawed_cents', v_take, 'debt_cents', v_amt - v_take);
end;
$$;

-- an administrator restored a won dispute (0254): a commission the dispute reversed comes back as pending (credited
-- again by the sweep), and the pair is converted back to its affiliate
create or replace function public.xaff_on_purchase_restored(p_purchase uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c public.exclusive_affiliate_commissions%rowtype;
begin
  select * into v_c from public.exclusive_affiliate_commissions where purchase_id = p_purchase for update;
  if v_c.id is null then return jsonb_build_object('ok', true, 'skipped', 'no_commission'); end if;
  if v_c.status <> 'reversed' or v_c.reversal_reason is distinct from 'disputed' then return jsonb_build_object('ok', true, 'skipped', 'not_disputed'); end if;
  update public.exclusive_affiliate_commissions
     set status = 'pending', reversed_at = null, reversal_reason = null, clawed_cents = 0, debt_cents = 0,
         release_at = greatest(release_at, now()), note = 'Restored after a won dispute', updated_at = now()
   where id = v_c.id;
  update public.exclusive_affiliate_attributions
     set status = 'converted', affiliate_id = v_c.affiliate_id, link_kind = v_c.link_kind, converted_purchase_id = p_purchase, converted_at = now(), updated_at = now()
   where subscriber_id = v_c.subscriber_id and creator_id = v_c.creator_id and status = 'open';
  insert into public.financial_audit_log (action, target_type, target_id, details)
  values ('xaff_commission_restored', 'exclusive_affiliate_commission', v_c.id::text, jsonb_build_object('purchase_id', p_purchase, 'affiliate_id', v_c.affiliate_id));
  return jsonb_build_object('ok', true, 'restored', true);
end;
$$;

create or replace function public.xaff_process(p_purchase uuid, p_event text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if p_event = 'paid' then return public.xaff_on_purchase_paid(p_purchase); end if;
  if p_event = 'restored' then return public.xaff_on_purchase_restored(p_purchase); end if;
  if p_event = 'reversed' then
    select status into v_status from public.sub_purchases where id = p_purchase;
    if v_status not in ('refunded', 'disputed', 'reversed') then return jsonb_build_object('ok', true, 'skipped', 'not_reversed'); end if;
    return public.xaff_on_purchase_reversed(p_purchase, v_status);
  end if;
  return jsonb_build_object('ok', false, 'reason', 'invalid');
end;
$$;

-- 🔴 the integration point. AFTER the status change, in the payment's own transaction. Never fails the payment.
create or replace function public.xaff_purchase_status_changed() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_event text;
begin
  if new.status = 'paid' and old.status in ('initiated', 'failed') then v_event := 'paid';
  elsif old.status = 'paid' and new.status in ('refunded', 'disputed', 'reversed') then v_event := 'reversed';
  elsif old.status = 'disputed' and new.status = 'paid' then v_event := 'restored';
  else
    return null;
  end if;
  begin
    perform public.xaff_process(new.id, v_event);
  exception when others then
    raise warning 'exclusive affiliate % step for purchase % deferred: %', v_event, new.id, sqlerrm;
    begin
      insert into public.exclusive_affiliate_retry (purchase_id, event, attempts, last_error)
      values (new.id, v_event, 0, left(sqlerrm, 300))
      on conflict (purchase_id, event) do update set last_error = excluded.last_error, done_at = null, updated_at = now();
    exception when others then
      raise warning 'exclusive affiliate retry not recorded for purchase %: %', new.id, sqlerrm;
    end;
  end;
  return null;
end;
$$;

-- the sweep (10-minute reconcile, and for one affiliate before their dashboard is shown):
--   1 · finishes steps the trigger handed over (everyone only)
--   2 · pending -> available once the hold is over and the checks pass (otherwise hold_reason says why)
--   3 · available -> paid: credited to the affiliate's SUB balance (debt first), once the total reaches payoutMinCents
create or replace function public.xaff_release(p_affiliate uuid default null, p_limit integer default 200) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_cfg      jsonb := public.xaff_config();
  v_r        record;
  v_c        public.exclusive_affiliate_commissions%rowtype;
  v_b        public.sub_balances%rowtype;
  v_aff      uuid;
  v_hold     text;
  v_sum      bigint;
  v_pay      bigint;
  v_seq      integer;
  v_retried  integer := 0;
  v_released integer := 0;
  v_paid     integer := 0;
  v_lim      integer := least(greatest(coalesce(p_limit, 200), 1), 1000);
begin
  if p_affiliate is null then
    for v_r in select purchase_id, event from public.exclusive_affiliate_retry where done_at is null and attempts < 50 order by updated_at limit 20 for update skip locked loop
      begin
        perform public.xaff_process(v_r.purchase_id, v_r.event);
        update public.exclusive_affiliate_retry set done_at = now(), attempts = attempts + 1, updated_at = now() where purchase_id = v_r.purchase_id and event = v_r.event;
        v_retried := v_retried + 1;
      exception when others then
        update public.exclusive_affiliate_retry set attempts = attempts + 1, last_error = left(sqlerrm, 300), updated_at = now() where purchase_id = v_r.purchase_id and event = v_r.event;
      end;
    end loop;
  end if;

  for v_c in select * from public.exclusive_affiliate_commissions
              where status = 'pending' and release_at <= now() and (p_affiliate is null or affiliate_id = p_affiliate)
              order by release_at limit v_lim for update skip locked loop
    v_hold := null;
    if v_c.under_review then v_hold := 'review';
    elsif not exists (select 1 from public.sub_purchases where id = v_c.purchase_id and status = 'paid') then v_hold := 'payment_not_settled';
    elsif not exists (select 1 from public.exclusive_affiliates where user_id = v_c.affiliate_id and status = 'approved') then v_hold := 'affiliate_suspended';
    elsif exists (select 1 from public.profiles where id = v_c.affiliate_id and coalesce(is_suspended, false))
       or exists (select 1 from public.reward_profiles where user_id = v_c.affiliate_id and coalesce(restricted, false)) then v_hold := 'account_restricted';
    end if;
    if v_hold is null then
      update public.exclusive_affiliate_commissions set status = 'available', available_at = now(), hold_reason = null, updated_at = now() where id = v_c.id;
      v_released := v_released + 1;
    elsif v_hold is distinct from v_c.hold_reason then
      update public.exclusive_affiliate_commissions set hold_reason = v_hold, updated_at = now() where id = v_c.id;
    end if;
  end loop;

  for v_aff in select distinct affiliate_id from public.exclusive_affiliate_commissions
                where status = 'available' and (p_affiliate is null or affiliate_id = p_affiliate) limit v_lim loop
    continue when not exists (select 1 from public.exclusive_affiliates where user_id = v_aff and status = 'approved');
    continue when exists (select 1 from public.profiles where id = v_aff and coalesce(is_suspended, false))
               or exists (select 1 from public.reward_profiles where user_id = v_aff and coalesce(restricted, false));
    select coalesce(sum(commission_cents), 0) into v_sum from public.exclusive_affiliate_commissions where affiliate_id = v_aff and status = 'available';
    continue when v_sum < (v_cfg ->> 'payoutMinCents')::bigint;
    -- lock order: the balance row first, then the commissions
    insert into public.sub_balances (creator_id) values (v_aff) on conflict (creator_id) do nothing;
    select * into v_b from public.sub_balances where creator_id = v_aff for update;
    for v_c in select * from public.exclusive_affiliate_commissions where affiliate_id = v_aff and status = 'available' order by available_at, id for update loop
      v_seq := v_c.credit_seq + 1;
      v_pay := least(v_b.debt_cents, v_c.commission_cents);
      update public.sub_balances
         set available_cents = available_cents + v_c.commission_cents - v_pay, debt_cents = debt_cents - v_pay, updated_at = now()
       where creator_id = v_aff returning * into v_b;
      insert into public.sub_ledger (creator_id, kind, amount_cents, pending_after, available_after, reference, note)
      values (v_aff, 'affiliate_commission', v_c.commission_cents, v_b.pending_cents, v_b.available_cents, 'xaff:' || v_c.id::text || ':' || v_seq::text,
              case when v_pay > 0 then 'Affiliate commission, after settling a refund' else 'Affiliate commission' end);
      update public.exclusive_affiliate_commissions set status = 'paid', paid_at = now(), credit_seq = v_seq, updated_at = now() where id = v_c.id;
      insert into public.financial_audit_log (action, target_type, target_id, details)
      values ('xaff_commission_paid', 'exclusive_affiliate_commission', v_c.id::text, jsonb_build_object('affiliate_id', v_aff, 'commission_cents', v_c.commission_cents, 'debt_settled', v_pay));
      v_paid := v_paid + 1;
    end loop;
  end loop;
  return jsonb_build_object('ok', true, 'retried', v_retried, 'released', v_released, 'paid', v_paid);
end;
$$;

-- an administrator acts on one commission: cancel (not yet paid in), reverse (any state, money back as above), or
-- clear a review hold (the open flags on it are marked cleared)
create or replace function public.xaff_admin_commission(p_id uuid, p_action text, p_admin uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_c public.exclusive_affiliate_commissions%rowtype;
  v_out jsonb;
begin
  if p_id is null or p_admin is null or p_action not in ('cancel', 'reverse', 'clear_review') or coalesce(trim(p_note), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into v_c from public.exclusive_affiliate_commissions where id = p_id;
  if v_c.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_action = 'reverse' then
    v_out := public.xaff_on_purchase_reversed(v_c.purchase_id, 'admin');
  elsif p_action = 'cancel' then
    select * into v_c from public.exclusive_affiliate_commissions where id = p_id for update;
    if v_c.status not in ('pending', 'available') then return jsonb_build_object('ok', false, 'reason', 'not_allowed', 'status', v_c.status); end if;
    update public.exclusive_affiliate_commissions set status = 'cancelled', cancelled_at = now(), note = left(trim(p_note), 300), updated_at = now() where id = p_id;
    update public.exclusive_affiliate_flags set resolved_at = now(), resolved_by = p_admin, resolution = 'cancelled' where commission_id = p_id and resolved_at is null;
    v_out := jsonb_build_object('ok', true, 'status', 'cancelled');
  else
    update public.exclusive_affiliate_commissions set under_review = false, updated_at = now() where id = p_id;
    update public.exclusive_affiliate_flags set resolved_at = now(), resolved_by = p_admin, resolution = 'cleared' where commission_id = p_id and resolved_at is null;
    v_out := jsonb_build_object('ok', true, 'status', v_c.status);
  end if;
  insert into public.financial_audit_log (actor_id, action, target_type, target_id, details)
  values (p_admin, 'xaff_commission_' || p_action, 'exclusive_affiliate_commission', p_id::text, jsonb_build_object('note', left(trim(p_note), 300), 'result', v_out));
  return v_out;
end;
$$;

-- one affiliate's figures (their dashboard). Counts and USD cents only.
create or replace function public.xaff_affiliate_summary(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'clicks', (select count(*) from public.exclusive_affiliate_clicks where affiliate_id = p_user),
    'referred_subscribers', (select count(*) from public.exclusive_affiliate_attributions where affiliate_id = p_user and status = 'converted'),
    'conversions', (select count(*) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status not in ('reversed', 'cancelled')),
    'generated_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status not in ('reversed', 'cancelled')),
    'pending_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status = 'pending'),
    'available_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status = 'available'),
    'paid_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status = 'paid'),
    'reversed_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status = 'reversed'),
    'next_release_at', (select min(release_at) from public.exclusive_affiliate_commissions where affiliate_id = p_user and status = 'pending')
  )
$$;

-- the programme's figures (Admin -> Exclusive affiliates). Counts and USD cents only.
create or replace function public.xaff_admin_summary() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'applicants', (select count(*) from public.exclusive_affiliates),
    'pending', (select count(*) from public.exclusive_affiliates where status = 'pending'),
    'approved', (select count(*) from public.exclusive_affiliates where status = 'approved'),
    'rejected', (select count(*) from public.exclusive_affiliates where status = 'rejected'),
    'suspended', (select count(*) from public.exclusive_affiliates where status = 'suspended'),
    'clicks_30d', (select count(*) from public.exclusive_affiliate_clicks where created_at > now() - interval '30 days'),
    'referred_subscribers', (select count(*) from public.exclusive_affiliate_attributions where status = 'converted'),
    'conversions', (select count(*) from public.exclusive_affiliate_commissions where status not in ('reversed', 'cancelled')),
    'referred_gross_cents', (select coalesce(sum(price_cents + buyer_fee_cents), 0) from public.exclusive_affiliate_commissions where status not in ('reversed', 'cancelled')),
    'commissions_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where status not in ('reversed', 'cancelled')),
    'pending_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where status = 'pending'),
    'available_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where status = 'available'),
    'paid_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where status = 'paid'),
    'reversed_cents', (select coalesce(sum(commission_cents), 0) from public.exclusive_affiliate_commissions where status = 'reversed'),
    'debt_cents', (select coalesce(sum(debt_cents), 0) from public.exclusive_affiliate_commissions where status = 'reversed'),
    'open_flags', (select count(*) from public.exclusive_affiliate_flags where resolved_at is null),
    'retry_open', (select count(*) from public.exclusive_affiliate_retry where done_at is null),
    'ranking', coalesce((
      select jsonb_agg(r order by r.commissions_cents desc, r.affiliate_id)
        from (select affiliate_id, count(*) as conversions, sum(commission_cents) as commissions_cents, sum(price_cents + buyer_fee_cents) as gross_cents
                from public.exclusive_affiliate_commissions where status not in ('reversed', 'cancelled')
               group by affiliate_id order by sum(commission_cents) desc, affiliate_id limit 20) r), '[]'::jsonb)
  )
$$;

do $$
declare
  f text;
begin
  execute 'drop trigger if exists exclusive_affiliates_code_guard on public.exclusive_affiliates';
  execute 'create trigger exclusive_affiliates_code_guard before update of code on public.exclusive_affiliates for each row execute function public.xaff_code_guard()';
  execute 'drop trigger if exists sub_purchases_exclusive_affiliate on public.sub_purchases';
  execute 'create trigger sub_purchases_exclusive_affiliate after update of status on public.sub_purchases for each row when (old.status is distinct from new.status) execute function public.xaff_purchase_status_changed()';
  foreach f in array array[
    'public.xaff_int(jsonb, text, integer, integer, integer)',
    'public.xaff_config()',
    'public.xaff_new_code()',
    'public.xaff_code_guard()',
    'public.xaff_apply(uuid, text, text, text)',
    'public.xaff_admin_decide(uuid, text, uuid, text, text)',
    'public.xaff_admin_set_terms(uuid, integer, text, integer, uuid)',
    'public.xaff_attribute(uuid, uuid)',
    'public.xaff_record_click(text, uuid, uuid)',
    'public.xaff_on_purchase_paid(uuid)',
    'public.xaff_on_purchase_reversed(uuid, text)',
    'public.xaff_on_purchase_restored(uuid)',
    'public.xaff_process(uuid, text)',
    'public.xaff_purchase_status_changed()',
    'public.xaff_release(uuid, integer)',
    'public.xaff_admin_commission(uuid, text, uuid, text)',
    'public.xaff_affiliate_summary(uuid)',
    'public.xaff_admin_summary()'
  ] loop
    execute 'revoke all on function ' || f || ' from public, anon, authenticated';
  end loop;
  foreach f in array array[
    'public.xaff_config()',
    'public.xaff_apply(uuid, text, text, text)',
    'public.xaff_admin_decide(uuid, text, uuid, text, text)',
    'public.xaff_admin_set_terms(uuid, integer, text, integer, uuid)',
    'public.xaff_attribute(uuid, uuid)',
    'public.xaff_record_click(text, uuid, uuid)',
    'public.xaff_release(uuid, integer)',
    'public.xaff_admin_commission(uuid, text, uuid, text)',
    'public.xaff_affiliate_summary(uuid)',
    'public.xaff_admin_summary()'
  ] loop
    execute 'grant execute on function ' || f || ' to service_role';
  end loop;
end;
$$;
