-- ═══════════════════════════════════════════════════════════════════════════
--  0317 — Exclusive affiliate programme: tables (2026-11-01)
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Owner spec "FRENZSAVE — EXCLUSIVE AFFILIATE PROGRAMME" + decisions D1–D7 (2026-11-01). A programme for Frenz
-- Exclusive (SUB) subscriptions, SEPARATE from the AI affiliate programme: nothing in affiliate_accounts,
-- affiliate_commissions, referral_attributions or share_links (0187 / 0255 / 0309) is read, written or changed here.
--
--   exclusive_affiliates              one row per member: the application, its status (pending / approved / rejected /
--                                     suspended), the admin's reasons and notes, the per-affiliate rate / basis
--                                     overrides, and the referral code — created ONLY on approval, never changed (0318
--                                     trigger). One row per member = one active application per member.
--   exclusive_affiliate_creator_optins a creator lets OTHER affiliates promote their Exclusive (D1). Off by default.
--   exclusive_affiliate_clicks        every valid click on an affiliate link (affiliate, referred creator, the visitor
--                                     once known). The click id is the unguessable token the browser carries.
--   exclusive_affiliate_attributions  ONE row per (subscriber, creator): last click wins while it is open, 30 days by
--                                     default; once the subscriber's first purchase from that creator settles through it
--                                     it is CONVERTED and never moves to another affiliate (D5).
--   exclusive_affiliate_commissions   the commission ledger: one row per SUB purchase at most (unique purchase_id),
--                                     pending -> available -> paid (credited to the SUB balance), or reversed / cancelled.
--   exclusive_affiliate_flags         fraud / review flags for the admin; a 'hold' flag keeps a commission from release.
--   exclusive_affiliate_retry         a commission step the payment trigger could not finish (it never fails a payment):
--                                     the 10-minute sweep finishes it.
--
-- sub_ledger gains two kinds (D2): 'affiliate_commission' (a commission paid into the SUB balance) and
-- 'affiliate_reversal' (taken back after a refund or dispute — from available, the rest as debt). They are never
-- 'earning' / 'clawback', so creator analytics (0252) and lifetime_cents (subscription earnings) are unchanged.
--
-- No existing table, column, function, policy or grant is changed except the sub_ledger kind list (restated whole,
-- widened only). Every table: RLS on, owner read only where the owner should see it, writes by the server only.
-- Additive and re-runnable. Run AFTER 0316, then 0318. No semicolon inside any quoted string.
-- Every dollar-quoted block is at the end (there are none in this file).

-- ── affiliates (the application and the approved programme member) ─────────
create table if not exists public.exclusive_affiliates (
  user_id            uuid primary key references auth.users (id) on delete cascade,
  status             text not null default 'pending',
  code               text unique,
  promo_channels     text,
  audience           text,
  pitch              text,
  terms_accepted_at  timestamptz not null default now(),
  rejection_reason   text,
  suspension_reason  text,
  admin_note         text,
  rate_bp            integer,
  basis              text,
  fixed_cents        integer,
  applied_at         timestamptz not null default now(),
  decided_at         timestamptz,
  decided_by         uuid references auth.users (id) on delete set null,
  approved_at        timestamptz,
  suspended_at       timestamptz,
  applications       integer not null default 1,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.exclusive_affiliates drop constraint if exists exclusive_affiliates_chk;
alter table public.exclusive_affiliates add constraint exclusive_affiliates_chk check (
  status in ('pending', 'approved', 'rejected', 'suspended')
  and (code is null or code ~ '^[a-hj-km-np-z2-9]{8}$')
  and (status not in ('approved', 'suspended') or code is not null)
  and (promo_channels is null or char_length(promo_channels) <= 300)
  and (audience is null or char_length(audience) <= 120)
  and (pitch is null or char_length(pitch) <= 1000)
  and (rejection_reason is null or char_length(rejection_reason) <= 500)
  and (suspension_reason is null or char_length(suspension_reason) <= 500)
  and (admin_note is null or char_length(admin_note) <= 1000)
  and (rate_bp is null or rate_bp between 0 and 5000)
  and (basis is null or basis in ('price', 'platform_fee', 'fixed'))
  and (fixed_cents is null or fixed_cents between 0 and 100000)
  and applications >= 1);
create index if not exists exclusive_affiliates_status_idx on public.exclusive_affiliates (status, applied_at desc);
alter table public.exclusive_affiliates enable row level security;
drop policy if exists "exclusive affiliates own read" on public.exclusive_affiliates;
create policy "exclusive affiliates own read" on public.exclusive_affiliates
  for select using ((select auth.uid()) = user_id);
revoke insert, update, delete, truncate on public.exclusive_affiliates from anon, authenticated;

-- ── creators who let other affiliates promote them (D1) ────────────────────
create table if not exists public.exclusive_affiliate_creator_optins (
  creator_id uuid primary key references auth.users (id) on delete cascade,
  opted_in   boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.exclusive_affiliate_creator_optins enable row level security;
drop policy if exists "exclusive affiliate optin own read" on public.exclusive_affiliate_creator_optins;
create policy "exclusive affiliate optin own read" on public.exclusive_affiliate_creator_optins
  for select using ((select auth.uid()) = creator_id);
revoke insert, update, delete, truncate on public.exclusive_affiliate_creator_optins from anon, authenticated;

-- ── clicks ─────────────────────────────────────────────────────────────────
create table if not exists public.exclusive_affiliate_clicks (
  id           uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references auth.users (id) on delete cascade,
  creator_id   uuid not null references auth.users (id) on delete cascade,
  link_kind    text not null,
  visitor_id   uuid references auth.users (id) on delete set null,
  claimed_at   timestamptz,
  created_at   timestamptz not null default now()
);
alter table public.exclusive_affiliate_clicks drop constraint if exists exclusive_affiliate_clicks_chk;
alter table public.exclusive_affiliate_clicks add constraint exclusive_affiliate_clicks_chk check (
  link_kind in ('own', 'creator') and ((link_kind = 'own') = (affiliate_id = creator_id)));
create index if not exists exclusive_affiliate_clicks_affiliate_idx on public.exclusive_affiliate_clicks (affiliate_id, created_at desc);
create index if not exists exclusive_affiliate_clicks_visitor_idx on public.exclusive_affiliate_clicks (visitor_id) where visitor_id is not null;
alter table public.exclusive_affiliate_clicks enable row level security;
revoke insert, update, delete, truncate on public.exclusive_affiliate_clicks from anon, authenticated;

-- ── attributions: one per (subscriber, creator) ────────────────────────────
create table if not exists public.exclusive_affiliate_attributions (
  id                    uuid primary key default gen_random_uuid(),
  subscriber_id         uuid not null references auth.users (id) on delete cascade,
  creator_id            uuid not null references auth.users (id) on delete cascade,
  affiliate_id          uuid not null references auth.users (id) on delete cascade,
  link_kind             text not null,
  click_id              uuid references public.exclusive_affiliate_clicks (id) on delete set null,
  first_click_at        timestamptz not null,
  last_click_at         timestamptz not null,
  expires_at            timestamptz not null,
  status                text not null default 'open',
  converted_purchase_id uuid references public.sub_purchases (id) on delete set null,
  converted_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.exclusive_affiliate_attributions drop constraint if exists exclusive_affiliate_attributions_chk;
alter table public.exclusive_affiliate_attributions add constraint exclusive_affiliate_attributions_chk check (
  status in ('open', 'converted') and link_kind in ('own', 'creator')
  and subscriber_id <> affiliate_id and subscriber_id <> creator_id
  and expires_at >= last_click_at and last_click_at >= first_click_at
  and ((status = 'converted') = (converted_at is not null)));
create unique index if not exists exclusive_affiliate_attributions_pair_uidx on public.exclusive_affiliate_attributions (subscriber_id, creator_id);
create index if not exists exclusive_affiliate_attributions_affiliate_idx on public.exclusive_affiliate_attributions (affiliate_id, status);
alter table public.exclusive_affiliate_attributions enable row level security;
revoke insert, update, delete, truncate on public.exclusive_affiliate_attributions from anon, authenticated;

-- ── the commission ledger ──────────────────────────────────────────────────
create table if not exists public.exclusive_affiliate_commissions (
  id               uuid primary key default gen_random_uuid(),
  affiliate_id     uuid not null references auth.users (id) on delete cascade,
  creator_id       uuid not null references auth.users (id) on delete cascade,
  subscriber_id    uuid not null references auth.users (id) on delete cascade,
  purchase_id      uuid not null references public.sub_purchases (id),
  attribution_id   uuid references public.exclusive_affiliate_attributions (id) on delete set null,
  purchase_kind    text not null,
  link_kind        text not null,
  price_cents      bigint not null,
  buyer_fee_cents  bigint not null,
  months           smallint not null default 1,
  basis            text not null,
  rate_bp          integer,
  fixed_cents      integer,
  base_cents       bigint not null,
  commission_cents bigint not null,
  currency         text not null default 'USD',
  status           text not null default 'pending',
  hold_reason      text,
  under_review     boolean not null default false,
  release_at       timestamptz not null,
  available_at     timestamptz,
  paid_at          timestamptz,
  reversed_at      timestamptz,
  cancelled_at     timestamptz,
  reversal_reason  text,
  clawed_cents     bigint not null default 0,
  debt_cents       bigint not null default 0,
  credit_seq       integer not null default 0,
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.exclusive_affiliate_commissions drop constraint if exists exclusive_affiliate_commissions_chk;
alter table public.exclusive_affiliate_commissions add constraint exclusive_affiliate_commissions_chk check (
  status in ('pending', 'available', 'paid', 'reversed', 'cancelled')
  and purchase_kind in ('first', 'subsequent') and link_kind in ('own', 'creator')
  and basis in ('price', 'platform_fee', 'fixed')
  and (rate_bp is null or rate_bp between 0 and 5000) and (fixed_cents is null or fixed_cents between 0 and 100000)
  and price_cents > 0 and buyer_fee_cents >= 0 and base_cents >= 0 and commission_cents > 0
  and currency = 'USD' and affiliate_id <> subscriber_id and creator_id <> subscriber_id
  and clawed_cents >= 0 and debt_cents >= 0 and clawed_cents + debt_cents <= commission_cents and credit_seq >= 0
  and (reversal_reason is null or reversal_reason in ('refunded', 'disputed', 'reversed', 'admin'))
  and (status <> 'paid' or paid_at is not null)
  and (status <> 'reversed' or reversed_at is not null)
  and (status <> 'cancelled' or cancelled_at is not null));
-- 🔴 the one-commission-per-payment guarantee (spec E / G): a duplicate webhook, return page, reconcile or a
-- concurrent settlement can never write a second commission for the same purchase
create unique index if not exists exclusive_affiliate_commissions_purchase_uidx on public.exclusive_affiliate_commissions (purchase_id);
create index if not exists exclusive_affiliate_commissions_affiliate_idx on public.exclusive_affiliate_commissions (affiliate_id, created_at desc);
create index if not exists exclusive_affiliate_commissions_due_idx on public.exclusive_affiliate_commissions (release_at) where status = 'pending';
create index if not exists exclusive_affiliate_commissions_available_idx on public.exclusive_affiliate_commissions (affiliate_id) where status = 'available';
alter table public.exclusive_affiliate_commissions enable row level security;
revoke insert, update, delete, truncate on public.exclusive_affiliate_commissions from anon, authenticated;

-- ── review flags ───────────────────────────────────────────────────────────
create table if not exists public.exclusive_affiliate_flags (
  id            bigint generated always as identity primary key,
  affiliate_id  uuid references auth.users (id) on delete cascade,
  commission_id uuid references public.exclusive_affiliate_commissions (id) on delete cascade,
  purchase_id   uuid references public.sub_purchases (id) on delete set null,
  kind          text not null,
  severity      text not null default 'info',
  details       jsonb not null default '{}'::jsonb,
  resolved_at   timestamptz,
  resolved_by   uuid references auth.users (id) on delete set null,
  resolution    text,
  created_at    timestamptz not null default now()
);
alter table public.exclusive_affiliate_flags drop constraint if exists exclusive_affiliate_flags_chk;
alter table public.exclusive_affiliate_flags add constraint exclusive_affiliate_flags_chk check (
  kind in ('self_referral', 'burst', 'new_subscriber_account', 'quick_reversal', 'affiliate_not_active', 'account_restricted')
  and severity in ('info', 'hold') and (resolution is null or resolution in ('cleared', 'cancelled')));
create unique index if not exists exclusive_affiliate_flags_once_uidx on public.exclusive_affiliate_flags (commission_id, kind) where commission_id is not null;
create index if not exists exclusive_affiliate_flags_open_idx on public.exclusive_affiliate_flags (created_at desc) where resolved_at is null;
alter table public.exclusive_affiliate_flags enable row level security;
revoke insert, update, delete, truncate on public.exclusive_affiliate_flags from anon, authenticated;

-- ── steps the payment trigger handed to the sweep ──────────────────────────
create table if not exists public.exclusive_affiliate_retry (
  purchase_id uuid not null references public.sub_purchases (id) on delete cascade,
  event       text not null,
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  done_at     timestamptz,
  primary key (purchase_id, event)
);
alter table public.exclusive_affiliate_retry drop constraint if exists exclusive_affiliate_retry_chk;
alter table public.exclusive_affiliate_retry add constraint exclusive_affiliate_retry_chk check (event in ('paid', 'reversed', 'restored') and attempts >= 0);
create index if not exists exclusive_affiliate_retry_open_idx on public.exclusive_affiliate_retry (updated_at) where done_at is null;
alter table public.exclusive_affiliate_retry enable row level security;
revoke insert, update, delete, truncate on public.exclusive_affiliate_retry from anon, authenticated;

-- ── the SUB ledger's kinds (0254's list, restated whole, two added) ────────
alter table public.sub_ledger drop constraint if exists sub_ledger_kind_chk;
alter table public.sub_ledger add constraint sub_ledger_kind_chk
  check (kind in ('earning', 'release', 'withdrawal_hold', 'withdrawal_paid', 'withdrawal_return', 'clawback', 'adjustment', 'withdrawal_reversed', 'dispute_restore', 'affiliate_commission', 'affiliate_reversal'));

comment on table public.exclusive_affiliates is '0317: Exclusive affiliate programme members and applications. Separate from the AI affiliate programme.';
comment on table public.exclusive_affiliate_commissions is '0317: Exclusive affiliate commissions - one per SUB purchase at most. A platform marketing expense, never taken from the creator price, the buyer fee or any withdrawal fee.';
comment on table public.exclusive_affiliate_attributions is '0317: which affiliate referred a subscriber to a creator. Last click wins while open, converted on the first settled purchase and then permanent.';
