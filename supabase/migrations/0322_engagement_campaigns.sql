-- 0322 - Smart Notification Engine, Phase 1 foundation (owner, 2026-11-03).
--
-- Nothing in this file sends anything or turns anything on. It adds the places the engine will keep its state:
--
--   notification_settings.marketing_email         the member answer to marketing email. NULL = never answered,
--                                                 TRUE = yes, FALSE = no. No default on the column, so the
--                                                 table always tells never answered apart from an answer.
--                                                 What NULL means is policy in code, not data: owner decision
--                                                 D1 (lib/notifications/campaigns/policy.ts) allows it until
--                                                 the member opts out. FALSE always blocks. Pending legal review.
--   notification_settings.marketing_email_at      when that answer was given (proof of consent)
--   notification_settings.marketing_email_source  where it was given (settings, prompt, unsubscribe link, ...)
--   notification_settings.engagement_prefs        per engagement category, the member channel choice:
--                                                 {"come_back": {"push": true, "email": false}, ...}
--                                                 A missing key means both channels (requirement 3).
--                                                 Read by lib/notifications/campaigns/prefs.ts.
--
--   notification_campaigns        admin edits and on/off state for the campaigns declared in code
--                                 (lib/notifications/campaigns/registry.ts). Status defaults to draft and
--                                 no row is seeded, so every campaign is OFF until an admin turns it on.
--   notification_campaign_sends   the send ledger: one row per (campaign, member, channel, ref, anchor).
--                                 The unique key is the duplicate guard (claim by insert, do nothing on
--                                 conflict). It is also the retry queue, the delivery log and the source for
--                                 campaign analytics. Server only.
--
--   notifications_type_chk        restated WHOLE (0283 list plus four types: welcome, feature_tip, come_back,
--                                 chat_reminder). lib/streaks/notifications.test.ts reads this file as the
--                                 latest restatement.
--
--   two indexes                   conversations (last_message_at) for the 48 hour chat reminder range read,
--                                 profiles (created_at) for the onboarding signup windows.
--
-- Additive and idempotent. No semicolon and no apostrophe inside any comment or quoted string.
-- No dollar-quoted block anywhere in this file.

-- ── notification_settings ──────────────────────────────────────────────────────────────────────────────────
alter table public.notification_settings add column if not exists marketing_email boolean;
alter table public.notification_settings add column if not exists marketing_email_at timestamptz;
alter table public.notification_settings add column if not exists marketing_email_source text
  check (marketing_email_source is null or marketing_email_source ~ '^[a-z_]{1,32}$');
alter table public.notification_settings add column if not exists engagement_prefs jsonb not null default '{}'::jsonb
  check (jsonb_typeof(engagement_prefs) = 'object');
comment on column public.notification_settings.marketing_email is '0322: marketing email answer. NULL never answered, TRUE yes, FALSE no. FALSE always blocks marketing email. What NULL allows is policy in lib/notifications/campaigns/policy.ts.';
comment on column public.notification_settings.marketing_email_at is '0322: when the marketing email answer was given.';
comment on column public.notification_settings.marketing_email_source is '0322: where the marketing email answer was given (settings, prompt, unsubscribe link).';
comment on column public.notification_settings.engagement_prefs is '0322: per engagement category push and email choice. A missing key means both channels.';

-- ── notification_campaigns ─────────────────────────────────────────────────────────────────────────────────
create table if not exists public.notification_campaigns (
  key                 text primary key,
  status              text not null default 'draft',
  channels            text[] not null default array['push', 'email']::text[],
  content             jsonb not null default '{}'::jsonb,
  segment             jsonb not null default '{}'::jsonb,
  local_window_start  smallint not null default 10,
  local_window_end    smallint not null default 20,
  created_by          uuid references auth.users (id) on delete set null,
  updated_by          uuid references auth.users (id) on delete set null,
  activated_at        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint notification_campaigns_key_chk check (key ~ '^[a-z][a-z0-9_]{2,47}$'),
  constraint notification_campaigns_status_chk check (status in ('draft', 'active', 'paused', 'archived')),
  constraint notification_campaigns_channels_chk check (channels <@ array['push', 'email']::text[]),
  constraint notification_campaigns_content_chk check (jsonb_typeof(content) = 'object'),
  constraint notification_campaigns_segment_chk check (jsonb_typeof(segment) = 'object'),
  constraint notification_campaigns_window_chk check (local_window_start between 0 and 23 and local_window_end between 1 and 24 and local_window_start < local_window_end)
);
-- a table that already existed in some other shape keeps its columns: add each one that matters by name
alter table public.notification_campaigns add column if not exists status text not null default 'draft';
alter table public.notification_campaigns add column if not exists channels text[] not null default array['push', 'email']::text[];
alter table public.notification_campaigns add column if not exists content jsonb not null default '{}'::jsonb;
alter table public.notification_campaigns add column if not exists segment jsonb not null default '{}'::jsonb;
alter table public.notification_campaigns add column if not exists local_window_start smallint not null default 10;
alter table public.notification_campaigns add column if not exists local_window_end smallint not null default 20;
alter table public.notification_campaigns add column if not exists created_by uuid references auth.users (id) on delete set null;
alter table public.notification_campaigns add column if not exists updated_by uuid references auth.users (id) on delete set null;
alter table public.notification_campaigns add column if not exists activated_at timestamptz;
alter table public.notification_campaigns add column if not exists created_at timestamptz not null default now();
alter table public.notification_campaigns add column if not exists updated_at timestamptz not null default now();
comment on table public.notification_campaigns is '0322: admin state for the engagement campaigns declared in lib/notifications/campaigns/registry.ts. No row means the campaign is off.';
alter table public.notification_campaigns enable row level security;
-- no policy: only the server (service role) reads or writes it
revoke all on table public.notification_campaigns from anon, authenticated;

-- ── notification_campaign_sends ────────────────────────────────────────────────────────────────────────────
create table if not exists public.notification_campaign_sends (
  id            uuid primary key default gen_random_uuid(),
  campaign_key  text not null,
  user_id       uuid not null references auth.users (id) on delete cascade,
  channel       text not null,
  ref           text not null default '',
  anchor        text not null default '',
  status        text not null default 'pending',
  reason        text,
  attempts      integer not null default 0,
  claimed_at    timestamptz,
  sent_at       timestamptz,
  clicked_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint notification_campaign_sends_once unique (campaign_key, user_id, channel, ref, anchor),
  constraint notification_campaign_sends_key_chk check (campaign_key ~ '^[a-z][a-z0-9_]{2,47}$'),
  constraint notification_campaign_sends_channel_chk check (channel in ('push', 'email')),
  constraint notification_campaign_sends_ref_chk check (char_length(ref) <= 64),
  constraint notification_campaign_sends_anchor_chk check (char_length(anchor) <= 64),
  constraint notification_campaign_sends_status_chk check (status in ('pending', 'sending', 'sent', 'skipped', 'failed')),
  constraint notification_campaign_sends_reason_chk check (reason is null or reason ~ '^[a-z_]{1,40}$'),
  constraint notification_campaign_sends_attempts_chk check (attempts between 0 and 10)
);
alter table public.notification_campaign_sends add column if not exists ref text not null default '';
alter table public.notification_campaign_sends add column if not exists anchor text not null default '';
alter table public.notification_campaign_sends add column if not exists status text not null default 'pending';
alter table public.notification_campaign_sends add column if not exists reason text;
alter table public.notification_campaign_sends add column if not exists attempts integer not null default 0;
alter table public.notification_campaign_sends add column if not exists claimed_at timestamptz;
alter table public.notification_campaign_sends add column if not exists sent_at timestamptz;
alter table public.notification_campaign_sends add column if not exists clicked_at timestamptz;
alter table public.notification_campaign_sends add column if not exists created_at timestamptz not null default now();
alter table public.notification_campaign_sends add column if not exists updated_at timestamptz not null default now();
comment on table public.notification_campaign_sends is '0322: one row per campaign send (member, channel, ref, anchor). The unique key stops duplicates. Server only.';
-- what the hourly run retries
create index if not exists notification_campaign_sends_due_idx on public.notification_campaign_sends (created_at)
  where status in ('pending', 'sending', 'failed');
-- the per member daily cap
create index if not exists notification_campaign_sends_user_idx on public.notification_campaign_sends (user_id, created_at desc);
-- campaign analytics
create index if not exists notification_campaign_sends_campaign_idx on public.notification_campaign_sends (campaign_key, created_at desc);
alter table public.notification_campaign_sends enable row level security;
-- no policy: only the server (service role) reads or writes it
revoke all on table public.notification_campaign_sends from anon, authenticated;

-- ── the notification type whitelist, restated whole ────────────────────────────────────────────────────────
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
    'welcome','feature_tip','come_back','chat_reminder'
  )
);

-- ── indexes the engine reads with ──────────────────────────────────────────────────────────────────────────
-- the 48 hour chat reminder: one range read over one to one chats by their last message time
create index if not exists conversations_last_message_direct_idx on public.conversations (last_message_at)
  where type in ('direct', 'secret');
-- onboarding: members whose account is between N and M hours old
create index if not exists profiles_created_at_idx on public.profiles (created_at);
