/**
 * Data Domain Registry — the Enterprise Data Platform's map of the database.
 *
 * The brief's "Data Domains": every table this platform owns, grouped into a domain
 * with a single clear owner and a storage strategy. It is a CATALOGUE over the real
 * schema — the migrations in `supabase/migrations/` remain the authority — kept from
 * drifting by `data-domains.test.ts`, which asserts (a) every table named here exists
 * in a migration, and (b) every migration table is catalogued exactly once (clear
 * ownership, no orphans). So a new table without a home fails the suite.
 */

export type StorageKind =
  | "relational" // Supabase Postgres
  | "object" // Cloudflare R2 / Supabase Storage
  | "cache" // Upstash Redis
  | "search" // the cross-surface index
  | "event-log"; // the append-only events stream

export interface DataDomain {
  id: string;
  name: string;
  /** The module/lib that owns this domain's writes. */
  owner: string;
  description: string;
  /** Principal tables (each must exist in a migration, each owned by ONE domain). */
  tables: readonly string[];
  storage: StorageKind[];
}

export const DATA_DOMAINS: DataDomain[] = [
  {
    id: "identity",
    name: "Identity",
    owner: "lib/auth, lib/security, lib/admin",
    description:
      "Accounts, profiles and every authentication/authorisation factor. `admin_login_attempts` is the failed-sign-in ledger behind the admin login throttle — deliberately in Postgres rather than the Redis limiter, because that one fails open and a password form must not.",
    tables: [
      "profiles",
      // 0323: the handles an account gave up, so an old @link redirects to the current profile — service role only
      "handle_history",
      "admin_login_attempts",
      "account_security_settings",
      "security_pin",
      // 0282: the Frenz Coin transaction PIN (hash, attempts, reset codes) — function access only
      "coin_pins",
      "coin_pin_attempts",
      "coin_pin_resets",
      // 0354: the Private History PIN (hash, attempts, reset codes) and its unlock sessions — function access only
      "history_pins",
      "history_pin_attempts",
      "history_pin_resets",
      "history_private_sessions",
      // 0301: the admin dashboard lock (dashboard password + PIN hashes, attempts, unlock sessions, emailed links) — function access only
      "admin_lock_credentials",
      "admin_lock_attempts",
      "admin_lock_sessions",
      "admin_lock_links",
      "mfa_recovery_codes",
      "webauthn_credentials",
      "webauthn_challenges",
      "trusted_devices",
      "user_encryption_keys",
      "privacy_settings",
      // 0261: the age check — the outcome only (adult, or minor until the day they turn 18), never the date of birth
      "age_checks",
      // 0341: the month and day of a birthday (never the year), for the birthday email
      "member_birthdays",
      // 0344: a member's country and city, and who may see them
      "member_locations",
    ],
    storage: ["relational"],
  },
  {
    id: "social",
    name: "Social",
    owner: "lib/social",
    description: "Posts, reels, stories, engagement and the social graph.",
    tables: [
      "posts",
      "post_media",
      // 0326: Create Post — drafts, tags, mentions, people on media, places, albums, the processing queue
      "post_drafts",
      "post_draft_media",
      "hashtags",
      "post_hashtags",
      "post_mentions",
      "post_tagged_users",
      "post_media_tags",
      "locations",
      "albums",
      "media_jobs",
      "post_comments",
      "post_reactions",
      "post_polls",
      "poll_options",
      "poll_votes",
      "post_views",
      // 0297: the dated twin of posts.downloads_count (creator analytics)
      "post_download_events",
      // Watch-depth signal (Feature 15 Part 8, migration 0133) — how much of
      // a post was actually watched, not just that it was viewed.
      "post_watch_events",
      "post_guest_likes",
      "comment_reactions",
      // Creator-muted commenters (Feature 15 Part 5 tranche 4, migration
      // 0122) — narrower than a block: the muted user keeps following/
      // messaging/seeing the creator's posts, they just can't comment.
      "comment_muted_users",
      "reposts",
      // What a repost actually caused — impressions, opens and onward reposts,
      // one row per (repost, actor, event). Feature 15 Part 4, migration 0116.
      "repost_attributions",
      // A plain share's minimal history log — powers graded antispam
      // (allow/throttle/block) the way `reposts` powers repost's. Feature 15
      // Part 6, migration 0121.
      "share_events",
      // A sound decoupled from any one post — attachable to a reel, its own
      // page, discoverable/searchable. Feature 15 Part 7, migration 0125.
      "sounds",
      "sound_plays",
      // 0308: a member's saved sounds (the Sounds page's Save button and Saved tab)
      "sound_saves",
      "follows",
      // 0297: unfollows, written by a trigger on follows (creator analytics)
      "follow_events",
      "friendships",
      "friend_requests",
      "friend_request_ignores",
      "follow_requests",
      "follower_daily",
      "friend_favorites",
      "blocks",
      "muted_creators",
      "collections",
      "collection_items",
      "stories",
      /*
        Who watched a story, and who screenshotted it (migration 0181). Social
        rather than analytics: it is a named list of PEOPLE the author can read,
        not an aggregate — and it dies with the story it belongs to
        (ON DELETE CASCADE), as a 24-hour object's audience must.
      */
      "story_views",
      // Who reacted to a story (0288) — one row per person, read by the author only, gone with the story.
      "story_reactions",
      // Story highlights (0289): a member's named collections of their own stories, kept past 24 hours on the profile.
      "story_highlights",
      "story_highlight_items",
      // 0312: who opened a highlight (first view per person) — read by the highlight's owner only, gone with it.
      "story_highlight_views",
      // 0313: a member's story settings (default audience, replies rule, resharing) and their "Hide story from" list
      "story_settings",
      "story_hidden_from",
      "user_stickers",
      // 0303: a member's 3-second video stickers (vs:<uuid> in post_comments.sticker / user_stickers.sticker)
      "video_stickers",
      "user_home_preferences",
      // FrenzDNA™ — per-category interest weights, self-owned (Feature 15
      // Part 8, migration 0133).
      "user_interest_profile",
      // ── Creator Studio™ (Feature 15 Part 9, migration 0140) ──────────────
      // The dashboard a creator arranged for themselves.
      "creator_studio_prefs",
      // Content-calendar entries that are NOT posts: ideas, campaigns, events,
      // launches. Deliberately its own table — a plan has no media, no source
      // URL and no publisher semantics, and putting it in `posts` would place
      // non-content rows behind every feed query in the product.
      "content_plan",
      // Permission-based co-creation. An invite is pending until accepted, and
      // only an accepted collaborator is credited or may open the analytics.
      "post_collaborators",
      "user_presence_status",
      // Feature 19 Part 9 (0224): a member's own focus automations and private
      // presence history. Owner-only, read-time evaluated (no cron).
      "presence_schedules",
      "presence_history",
      "user_restrictions",
    ],
    storage: ["relational", "object"],
  },
  {
    id: "life-memories",
    name: "Life Memories",
    owner: "lib/social (time-capsules, journal)",
    description: "Time Capsule™ and the Private Journal — sealed/private planes over a member's own life story, never shown to anyone else.",
    tables: ["time_capsules", "journal_entries"],
    storage: ["relational"],
  },
  {
    id: "profile-platform",
    name: "Universal Profile Platform",
    owner: "lib/profile, lib/social (profile-platform)",
    description:
      "The Universal Profile Engine™: which modules a profile shows and to whom, plus the content those modules read — singular details (headline, mission, hours, contact), the professional showcase (experience, education, certifications, awards, publications, projects) and the business catalogue (products, services). The profile TYPE itself is a column on `profiles`, which the Identity domain owns — one identity, never a second row.",
    tables: [
      "profile_modules",
      "profile_details",
      "profile_credentials",
      "profile_offerings",
      "profile_appearance",
      // Migration 0110 — the backends Parts 14-16 declared but hadn't built.
      "profile_featured",
      "profile_events",
      "profile_event_rsvps",
      "profile_team_members",
      "profile_reviews",
      "profile_membership_tiers",
      // Feature 19 Part 13 (0227): creator memberships — a free community and SUB, paid
      // subscriptions in real money through Paystack, never AI credits. Money moves only through
      // settle_sub_purchase / reverse_sub_purchase / request_sub_withdrawal / resolve_withdrawal;
      // sub_balances is the running total of the immutable sub_ledger; financial_audit_log records
      // every money decision (actor, reference, before and after); sub_payout_accounts is the creator's
      // saved Paystack beneficiary and auto-withdrawal switch (server-only, shown masked); sub_posts / sub_post_media hold
      // subscriber-only posts whose files live in the PRIVATE bucket (keys only, never URLs).
      // Feature 19 Part 14 (0229): Shared Memories. A memory exists only when its owner kept one;
      // memory_people are friends on it, memory_media references existing media (no new storage),
      // memory_versions is every earlier version (trigger), collections group memories.
      // Feature 19 Part 15 (0230): a member's private history of their own network changes,
      // written by triggers only into the history of the person it belongs to (never about an unfollow).
      "graph_history",
      "memories",
      "memory_people",
      "memory_media",
      "memory_versions",
      "memory_collections",
      "memory_collection_items",
      "memory_reminder_dismissals",
      "creator_membership_settings",
      "creator_memberships",
      // Frenz Exclusive Part 5 (0250): one row per renewal reminder actually sent (the dedupe)
      "sub_membership_reminders",
      // Frenz Exclusive Part 6 (0251): one job per announcement / private post, one claim per recipient
      "sub_fanout_jobs",
      "sub_fanout_deliveries",
      "sub_purchases",
      "sub_promotions",
      "sub_balances",
      "sub_ledger",
      "sub_payout_accounts",
      "financial_audit_log",
      // 0317/0318 (owner, 2026-11-01): the Exclusive affiliate programme — applications, creator opt-ins, link clicks,
      // (subscriber, creator) attributions, the commission ledger (one per purchase), review flags, deferred steps.
      // Commissions are paid into sub_balances / sub_ledger (kinds affiliate_commission / affiliate_reversal) by
      // xaff_release; nothing here touches the AI affiliate tables (affiliate_accounts, affiliate_commissions).
      "exclusive_affiliates",
      "exclusive_affiliate_creator_optins",
      "exclusive_affiliate_clicks",
      "exclusive_affiliate_attributions",
      "exclusive_affiliate_commissions",
      "exclusive_affiliate_flags",
      "exclusive_affiliate_retry",
      // 0325: creators referring advertisers. Commissions are paid into sub_balances / sub_ledger (kinds ad_referral_commission / ad_referral_reversal).
      "ad_referral_codes",
      "ad_referrals",
      "ad_referral_commissions",
      "sub_posts",
      "sub_post_media",
      "sub_post_likes",
      // 0265: one row per visitor per day to a creator's profile, and per viewer per day to an exclusive post — Earnings & analytics
      "profile_visits",
      "sub_post_views",
      // 0297: an exclusive post locked preview seen / Subscribe tapped (the creator analytics funnel)
      "sub_preview_events",
      "sub_post_comments",
      "creator_notes",
      "creator_recognitions",
      "creator_sponsors",
      "creator_feedback",
      "profile_repositories",
      "profile_spaces",
      "profile_widgets",
      "profile_goals",
      "profile_snapshots",
      "profile_view_stats",
      // Migration 0114 — layout version history.
      "profile_versions",
    ],
    storage: ["relational"],
  },
  {
    id: "social-graph",
    name: "Social Graph",
    owner: "lib/social/graph",
    description:
      "The Social Graph™ OVERLAY (migration 0112). It deliberately owns no edges: follows, friendships, requests, favourites, blocks, mutes and restrictions all belong to the Social domain and stay the single source of truth. What lives here is what did not exist before — a member's PRIVATE annotation on an edge (a relationship label), their private groupings of edges (circles and their membership), and a record of who matters (trusted contacts, which grant no access). Every table is readable only by the person who created the row, never by the person it is about. Feature 19 Part 7 (0222) adds the two exceptions that are shared by design and nothing else: `friend_goals` (a friendship's Shared Bucket List, read and written by exactly those two friends while they are friends) and `friendship_timeline_hidden` (moments a member took off their own view of one friendship, owner-only). Part 8 (0223): `relationship_prefs` holds a member's private archive and reconnect-nudge choices per friend, owner-only. Part 10 (0225): circles become nestable, archivable Friend Lists. `relationship_tags` are private many-per-person tags and `circle_rules` are list automation rules, both owner-only. Smart lists are never stored. Part 12 (0226), the Professional Network: `pro_connections` (a professional relationship BOTH people confirm, each naming its role), `pro_recommendations` (shown only after the subject approves), `skill_endorsements` (from confirmed connections and friends only) and `pro_opportunities` (open roles). Unlike the private overlay above, these are about two people, so both may read them, and every write goes through the server. The Relationship Timeline itself stores nothing: it is read from timestamps other tables already own.",
    tables: ["relationship_labels", "social_circles", "circle_members", "trusted_contacts", "friend_goals", "friendship_timeline_hidden", "relationship_prefs", "relationship_tags", "circle_rules", "pro_connections", "pro_recommendations", "skill_endorsements", "pro_opportunities"],
    storage: ["relational"],
  },
  {
    id: "discovery",
    name: "Profile Discovery",
    owner: "lib/discovery, lib/social/profile-search",
    description:
      "Who can be FOUND, and by what (migration 0113). Per-member discoverability with a per-FIELD opt-in — city and country are off by default, because being findable by name is what a profile is for while being findable by location is a separate consent. Private bookmarks of other people (never disclosed to them), plus discovery analytics kept as DAILY AGGREGATES: a row per search would be the highest-write table here and would record who looked for whom, so counters answer the owner's question while storing nothing about any searcher. `profile_search_terms` has no column that could hold a searcher id. Contact Discovery (0220, Feature 19 Part 5): the browser hashes an address before it leaves the device, and the server keys that hash again with a secret no client can read (`contact_private_settings`) before looking it up in `contact_match_keys` (one keyed hash per CONFIRMED address). Unmatched hashes are never stored. `contact_matches` holds only the (owner, matched member) pairs a member chose to remember, and `contact_match_usage` is the per-day enumeration cap. Who may find a member this way is `profile_discovery.findable_by_email`. People You May Know (0221, Part 6): `people_suggestion_feedback` is a member's private answers to their suggestions (hide, not interested, already know, later), owner-only and never shown to the person it is about.",
    tables: [
      "profile_discovery",
      "profile_bookmarks",
      "profile_bookmark_lists",
      "profile_discovery_stats",
      "profile_search_terms",
      "contact_private_settings",
      "contact_match_keys",
      "contact_matches",
      "contact_match_usage",
      "people_suggestion_feedback",
    ],
    storage: ["relational"],
  },
  {
    id: "messaging",
    name: "Messaging",
    owner: "lib/social (messages)",
    description: "Conversations, messages, attachments and chat state.",
    tables: [
      "conversations",
      "conversation_members",
      "messages",
      "message_attachments",
      "message_reactions",
      "message_polls",
      "message_poll_votes",
      "message_send_failures",
      "starred_messages",
      "chat_appearance_preferences",
      // 0200: chat streaks (both people messaged on consecutive days), kept by a trigger
      "conversation_streaks",
    ],
    storage: ["relational", "object"],
  },
  {
    id: "media",
    name: "Media & Downloads",
    owner: "lib/media, lib/storage",
    description:
      "Extracted/stored media, streaming assets and the download ledger. `app_free_saves` (0359) is one row per free save a member made from a link in the native app (Pro saves are not counted): the member, a keyed hash of the app's random install id (never the id) and a hash of the link and format, so a free member's 5 saves are counted per account and per phone together and a retry is not a second save. Written only by claim_app_free_save; service role only. Kept (member set to null) when an account is deleted, so deleting an account does not refill the phone's count. 0365: counted per UTC month (`period`), the monthly number set by the admin (settings.app_limits); `app_reward_sessions` is one reward ad watched for one app Save (AdMob, a Frenz campaign or none available), good for its files for 30 minutes, spent by claim_app_save_monthly. Service role only.",
    tables: ["media_assets", "asset_usage", "downloads", "download_events", "app_free_saves", "app_reward_sessions"],
    storage: ["relational", "object"],
  },
  {
    id: "monetization",
    name: "Monetization",
    owner: "lib/monetization, lib/paystack",
    description:
      "Subscriptions, ads, affiliates, API access and offer gateways. The self-serve advertising platform (0195, lib/ads-platform) lives here too: `advertisers` (a member who buys ads — business name, display name, contact, status), `ad_campaigns` (a paid placement for an admin-set duration, with its price snapshot and the reference of the payment that verified it — never card data), `ad_creatives` (the image or video, its link and its validation verdicts — the media itself is in the public ad-creatives storage bucket), `ad_slots` (the 10-position rotation per placement), `ad_campaign_events` (the status and operator audit), `ad_events` (viewer events, deduplicated, pruned after 35 days) and `ad_campaign_daily_stats` (the durable per-day counters). Configuration — `ad_platform_settings`, `ad_formats`, `ad_placements`, `ad_durations`, `ad_pricing_plans`, `ad_promotions` — is admin data about no one. `ad_blocked_domains` (0196) is the admin list of destinations an ad may never link to (link shorteners are seeded) — domains and a reason, nothing about anyone. `ad_payment_quotes` (0197) is the price an advertiser was shown and pays — per-campaign lines, a total and an expiry; ad payments themselves are rows in the shared `ai_topup_attempts` ledger (purpose ad_campaign), never a table of their own. `ad_campaign_extensions` (0198) records extra days an advertiser bought for a running campaign — days, price, the payment reference and the end date it moved to; the payment itself is again an `ai_topup_attempts` row. Uploads land first in the PRIVATE `ad-creatives-staging` bucket and only a creative whose bytes passed the server check is copied into the public bucket. Part 8 (0206): `ad_invalid_daily` (filtered events per campaign, day and reason - admins only), `ad_ingest_counters` (per-minute ingest counts keyed by a daily network hash or the browser's analytics id, pruned after 10 minutes), `ad_risk_flags` (the admin review queue - counts as evidence, never an IP) and `ad_private_settings` (the hashing salt and, since 0219, the standing ×10 dashboard switch for campaigns that go live — readable by no client role). `ad_campaign_delivery` (0240) is the guaranteed-views contract of a views-based campaign — target, qualifying views credited so far (never past the target), the free extensions used and how it closed — counts only, nothing about a viewer. `ad_slot_waitlist` (0241) holds the members who asked to be told, by push and email, when a full placement has a free slot — a member id, a placement and when they were told. `ad_delivery_adjustments` (0242) logs every admin correction of a credited views count — the admin, a reason code, a note, before and after. `ad_campaign_reactions` (0246) is who liked or shared a paid ad — a member id, or for a signed-out visitor the anonymous analytics visitor id, once per campaign — and `ad_campaign_engagement` (0246) holds each campaign's like and share counts, which its advertiser reads. `ad_everywhere_prices` (0363) is the admin's one price, per campaign period and currency, for a promoted post shown Everywhere — configuration about no one.",
    tables: [
      "subscriptions",
      // 0332: Pro free trial attempts — one row per card-verification attempt, holding a reusable card authorization (service role only)
      "pro_trials",
      "ads",
      "ad_clicks",
      "ad_impressions",
      "affiliate_offers",
      "affiliate_clicks",
      "api_keys",
      "api_usage",
      "product_waitlist",
      "gateway_config",
      "gateway_impressions",
      "reward_sessions",
      "batch_sessions",
      "ad_platform_settings",
      "ad_formats",
      "ad_placements",
      "ad_durations",
      "ad_pricing_plans",
      "ad_everywhere_prices",
      "ad_promotions",
      "advertisers",
      "ad_campaigns",
      "ad_creatives",
      "ad_slots",
      "ad_campaign_events",
      "ad_events",
      "ad_campaign_daily_stats",
      "ad_blocked_domains",
      "ad_payment_quotes",
      "ad_campaign_extensions",
      "ad_invalid_daily",
      "ad_ingest_counters",
      "ad_risk_flags",
      "ad_private_settings",
      "ad_campaign_delivery",
      "ad_slot_waitlist",
      "ad_delivery_adjustments",
      "ad_campaign_reactions",
      "ad_campaign_engagement",
      // 0325: small businesses: the first-campaign trial, the Advertise page audience and case studies, house ads
      "ad_trial_claims",
      "ad_audience_stats",
      "ad_case_studies",
      "ad_house_daily",
      // 0340: ad.frenzsave.com applications and business enquiries
      "ad_enquiries",
    ],
    storage: ["relational", "object"],
  },
  {
    id: "moderation",
    name: "Trust & Moderation",
    owner: "lib/moderation",
    description: "Reports, AI assessments, appeals and operator alerts.",
    tables: ["reports", "moderation_ai_assessments", "moderation_appeals", "admin_alerts"],
    storage: ["relational"],
  },
  {
    id: "feedback",
    name: "Feedback",
    owner: "lib/notify, features/feedback",
    description:
      "App ratings, asked after two successful downloads and again no sooner than a fortnight later. Guests can rate — the downloader needs no account, so requiring one would collect feedback only from the least representative group — which is why the row carries a nullable user_id alongside the analytics visitor id.",
    tables: ["app_ratings", "app_bans"],
    storage: ["relational"],
  },
  {
    id: "support",
    name: "Support",
    owner: "lib/support",
    description: "1:1 support conversations between members and the admin team — one running thread per member and its messages.",
    tables: ["support_threads", "support_messages"],
    storage: ["relational"],
  },
  {
    id: "wallpapers",
    name: "Wallpapers",
    owner: "lib/wallpapers",
    description:
      "The admin-curated wallpaper library and its real engagement — likes, private saves and comments. Counters are trigger-maintained on the row so a grid of cards costs one query, not one per card. Images live in the public wallpapers bucket.",
    tables: ["wallpapers", "wallpaper_likes", "wallpaper_saves", "wallpaper_comments"],
    storage: ["relational", "object"],
  },
  {
    id: "verification",
    name: "Account Verification",
    owner: "lib/social/verification",
    description:
      "Blue-tick applications: the identity check, its decision and an append-only audit trail. Document images live in the PRIVATE verification-docs bucket and are only ever reached through short-lived signed URLs.",
    tables: ["verification_requests", "verification_events", "verification_purchases"],
    storage: ["relational", "object"],
  },
  {
    id: "notifications",
    name: "Notifications",
    owner: "lib/social (notifications), lib/push",
    description:
      "Notifications, per-category settings, per-creator subscriptions, broadcasts and push delivery.",
    tables: [
      "notifications",
      "notification_settings",
      "notification_sound_prefs",
      // Per-viewer, per-creator opt-ins (migration 0129). Belongs here rather
      // than in the social-graph domain: it is not follow state — you can want
      // notifications from someone you have not followed, and it decides what
      // gets DELIVERED, which is this domain's whole subject.
      "creator_notification_prefs",
      "notification_broadcasts",
      "push_subscriptions",
      // 0262: when a chat last emailed a member about new messages (the once-per-unread-batch throttle)
      "message_email_sends",
      // 0295: that a member was told about a message request in a chat — once per chat, no content
      "message_request_notices",
      "push_delivery_log",
      "milestone_log",
      // 0253 (Part 11): the hash of each member's one-click unsubscribe token (the switch itself is notification_settings.optional_email)
      "email_unsubscribe_tokens",
      // 0322: the engagement engine — admin state for the campaigns declared in lib/notifications/campaigns/registry.ts,
      // and the per-member send ledger (duplicate guard, retry queue, delivery log)
      "notification_campaigns",
      "notification_campaign_sends",
    ],
    storage: ["relational"],
  },
  {
    id: "content",
    name: "Content & Knowledge",
    owner: "lib/content",
    description: "The living content platform: authored items, versions, workflows and the genome graph.",
    tables: [
      "content_items",
      "content_versions",
      "content_schedules",
      "content_audit_log",
      "content_workflow_runs",
      "editorial_workflows",
      "editorial_comments",
      "workflow_stages",
      "stage_results",
      "publications",
      "product_genomes",
      "graph_edges",
      "compile_runs",
      "sync_findings",
      "schema_repairs",
      "link_health",
    ],
    storage: ["relational"],
  },
  {
    id: "learning",
    name: "Learning",
    owner: "lib/learning, lib/academy",
    description: "Course progress and the personal learning plane.",
    tables: ["learning_progress", "personal_learning_items"],
    storage: ["relational"],
  },
  {
    id: "localization",
    name: "Localization",
    owner: "lib/i18n",
    description: "Locales and the translation catalogue.",
    tables: ["locales", "translations"],
    storage: ["relational", "search"],
  },
  {
    id: "analytics",
    name: "Analytics",
    owner: "lib/analytics",
    description:
      "The unified event stream and derived traffic/engagement rollups, plus the enterprise analytics event pipeline: an append-only, exactly-once event log (analytics_events) and a canonical per-download record (analytics_downloads) for accurate, dedup-safe counting.",
    // visitor_devices (0329): every device, network address and browser a visitor was seen with — the admin people pages and banning
    tables: ["events", "analytics", "traffic_logs", "platform_stats", "analytics_events", "analytics_downloads", "visitor_devices"],
    storage: ["relational", "event-log"],
  },
  {
    id: "streaks",
    name: "Streaks",
    owner: "lib/streaks",
    description:
      "Daily-activity streaks for BOTH accounts and anonymous browser identities. `streaks` holds one row per identity (exactly one of user_id/anon_id, enforced by a CHECK); `streak_daily_activity` is the per-day ledger whose composite primary key is what makes crediting idempotent across tabs and devices; `streak_events` records runs ENDING and being restored, because `streaks` overwrites `current_streak` on a break and the length of the run that just ended exists nowhere else.",
    tables: ["streaks", "streak_daily_activity", "streak_events"],
    storage: ["relational"],
  },
  {
    id: "ai",
    name: "Frenz AI",
    owner: "lib/ai",
    description:
      "AI work and what it is allowed to cost. `ai_jobs` is one row per unit of work for every feature and provider — the tool is a column, not a table, so a second AI tool needs no schema of its own. `ai_usage_daily` is the per-member, per-day, per-feature allowance, written only by the atomic reserve/consume/release functions in migration 0141; it holds counters and no content. Storage is listed as object because a job's source and result live in the two PRIVATE buckets (frenz-ai-source, frenz-ai-results) and the row holds only their keys. `ai_guest_links` binds a signed-out browser identifier to the account that later claimed it, so signing up (or signing out) never grants a second daily allowance; it holds an opaque random id and a user id, and nothing about the person or what they cleaned. `ai_balances` is the prepaid balance a member tops up once their free allowance is spent, and `ai_balance_ledger` is the immutable record of every change to it — a top-up, an admin credit, a charge for one job, a refund when a paid job failed on our side. The ledger holds amounts in integer cents and a reference, never a card number, a payment method or anything the payment provider holds: settlement lives with Paystack and this side records only what was credited and why. `ai_topup_attempts` (0151) is one row per deposit a member started, written before they reach Paystack and updated with the outcome on return — success, failed or abandoned, with the provider's customer-facing reason line — so a declined card is a fact we hold and can tell the member about, not silence. `ai_product_balances` and `ai_product_ledger` (0154) are the same two shapes keyed by PRODUCT as well as member — one wallet per paid AI product, the first being Character Replace — so a recharge for one tool can never be spent by another; the ledger row carries the kind (recharge, processing charge, refund, adjustment, reversal), the status, the amount in integer minor units, the job it paid for, the immutable pricing snapshot it was charged under, and the operator id and reason on a manual adjustment. Nothing the payment provider holds. `ai_job_events` (0156) is the append-only audit trail of what the background did to a job — a webhook received, a finalization attempted or retried, a push sent or handed off, a refund, an operator's recovery action — service role only, because it carries provider and operator ids that are not the member's to read. `ai_provider_health` (0158) is the circuit breaker's memory: one row per provider model with its failure streak, its window and whether it is paused — operational state about a vendor, holding no member data at all. `ai_free_entitlements`, `ai_free_uses` and `ai_device_associations` (0162) are the complimentary-creation offer: how many free Character Replace creations a member was granted and used, the audit of each use with the NORMAL price that was not charged and its pricing snapshot, and the pseudonymous device ↔ account pairings (an HMAC of a server-set cookie plus a coarse network hash — never a raw fingerprint or an IP) that keep the offer from being farmed with new accounts. An entitlement is not money: none of it touches the product wallet or its ledger. `ai_subscriptions` (0167) is the member's AI plan — AI Pro or AI Max, apart from the site subscription — with its status, period and the payment provider's references (a customer code, a subscription code, an email token; never a card), written only after a verified Paystack charge. `ai_credit_ledger` (0167) is one row per job paid with included plan credits: reserved at start against the day and week keys it counted toward, settled when the result was delivered, released when it was not — with the plan, the limits and the configuration version that applied, so an allowance change later never rewrites what a generation cost. Credits are an internal allowance, not money: the ledger holds counts, never amounts the provider settled. `ai_provider_runs` (0168) is one row per request handed to an AI vendor — Replicate, fal.ai or ElevenLabs — with the vendor's own request id, the model, timings, the operator's cost ESTIMATE and, separately, an actual cost only when a vendor reports one; the provider comparison, the provider health panel and the admin connection test read it. Service role only: it carries vendor ids and error detail, never member content. `ai_audio_assets` (0170) is the member's Audio Library: one row per saved Text to Audio generation — the name they gave it, the object key in the results bucket, its length, size, character count and the voice and model it was made with — readable by its owner and nobody else, and deleted with the generation it came from. `ai_tta_free_usage` (0170) is the monthly free-character counter for that tool: a member id, a calendar-month key and a count, written only by the two atomic functions that take and release the allowance. It holds counters and no content at all. `ai_voice_clones` (0171) is the member's Voice Library: one row per voice they cloned, with the name and note they gave it, how much audio it was built from, the key of the first recording (kept in the PRIVATE source bucket so they can hear what they supplied), and the vendor's own voice id — which never leaves the server and is the only way a cloned voice can reach a provider call. It also holds the RIGHTS RECORD: when the member declared they own the voice or hold the speaker's permission, the name they typed as a signature, and the exact wording they were shown, stored per voice so a later change to that wording never rewrites what somebody agreed to. A cloned voice identifies a real person, so the row is readable by its owner alone, deleting it removes the voice at the vendor and the recordings with it, and nothing about it is ever sent to analytics. `ai_vc_free_usage` (0171) is the monthly free-voice counter, the same shape and the same two atomic functions as the characters above: a member id, a month key and a count, no content. `ai_feature_included_usage` (0185) is the same shape again for the admin feature table: the generations a member took from a feature's monthly INCLUDED allowance for their tier — a member id, a feature id, a month key and a count, written only by consume/release_feature_included. From 0184 the product wallet holds whole CREDITS (the row's currency column says CREDIT), bought in packs priced in USD; earlier ledger rows keep their money unit. `ai_topup_attempts` is, from 0186, the one payment-attempt ledger (Paystack; rows from the since-removed Bachs rail are kept as history) for both purposes (a credit pack, an AI plan), with the provider's own checkout id. `payment_provider_settings` (0272) is the payment-provider configuration the admin dashboard sets (today Flutterwave: its secret key, webhook secret hash and capability switches) — service role only, no client can read it, the admin API returns masks. `plan_renewals` (0274) is one row per Flutterwave transaction that extended a plan — unique per provider transaction, written only by apply_plan_renewal, with the paid-through time before and after; `plan_billing_reviews` (0274) is the queue of Flutterwave plan billing an admin must settle by hand (an unproven renewal, an unconfirmed activation or cancellation, an old subscription still charging after an upgrade). Both service role only; ids, amounts and reasons, never card data or an email. `bachs_checkouts` (0349) maps our payment reference to the Bachs checkout id — Bachs is asked about a payment by that id only — two ids and a time, service role only, nothing about the member. `bachs_virtual_accounts` (0357) is the Frenz Bachs bank account number members transfer naira to; `bank_transfer_deposits` (0357) is one row per transfer into it — the amount, the sender details the bank passed on (name, bank, account number, narration), how it was matched to a member or why it waits for an admin; `bank_transfer_payers` (0357) maps a sending bank account to the member it was confirmed for. All service role only. `payment_provider_events` (0186) is one row per verified webhook delivery — provider, event id, type, our reference and the outcome — so a redelivery is recognised; it holds ids, never card data. Rewards and referrals (0187): `share_links` is a member's secure share token for a piece of their content (owner, content type and id, click and signup counts — no visitor data); `referral_attributions` records which member brought a new member in (one referrer per member, never self); `reward_profiles` is a member's withdrawal qualification and any restriction; `reward_events` is one immutable row per reward — who earned it, for what, the amount and whether it was usable or withdrawable at that moment; `withdrawal_requests` is a member's cash-out request with the payout details they gave (shown to admins for manual payout) and its review trail. The wallet itself stays ai_product_balances / ai_product_ledger, which now carry the cashable part. `wallet_topup_reversals` (0278) is one row per refund or chargeback of a wallet top-up — what was due back, what was recovered from the wallet and any shortfall an admin must settle; `platform_fee_ledger` (0278) is the counter-entry of every transfer fee, the platform's fee income. Both service role only; amounts and references, never card data. Since 0278 the ledger, transfers, withdrawals, top-up attempts and SUB ledger keep their rows when an account is deleted (keyed by its id), with bank details redacted. Frenz Coin (0279) is a separate product in the same wallet tables (`frenz_coin`, US cents, with pending and held amounts); `coin_transfers` is one row per coin transfer with its fee parts and the rules it was priced under, service role only, no card data. `coin_deposits` (0280) is one row per settled Frenz Coin deposit — the amount, what the provider was paid, when it settled and the earliest time it may be released (the 72-hour hold) — and `coin_deposit_reversals` (0280) one row per refund or chargeback of one, with what was recovered and any shortfall; both service role only, amounts and references, never card data. `crypto_deposit_claims` (0319) is one row per Frenz Coin deposit made in a stablecoin: the coin, the chain, OUR receiving address and the exact amount the member was shown, the transaction hash they submitted (one live claim per transaction per chain) and the administrator's decision — never a private key or anything about the member's own wallet beyond the transaction they chose to tell us; service role only. `coin_autorenewals` (0320) is a member's ‘renew from my wallet’ switch per subscription (an Exclusive creator, or a plan) and the period end a ‘couldn’t renew’ notice was already sent for — no amounts; service role only. `coin_transfer_corrections` (0283) is one row per administrator correction of a coin transfer (a fee refund or a platform-funded credit to the sender, with the reason) and `coin_notification_claims` (0283) one key per coin notification sent, so none is sent twice; service role only. Frenz Gift Coin (0290) is a fourth product in the same wallet tables (`frenz_gift`, integer FGC minor units, currency FGC), moved only by conversions and audited corrections; `fgc_conversions` is one row per FC to FGC or FGC to FC conversion with the rate, the rounding remainder, the fee parts, the rules snapshot and version and the ledger rows it wrote, service role only, append-only. `gift_stickers` (0291) is the gift sticker catalogue (name, description, rarity, price in FGC, artwork URLs, category, featured, published, order, archived — never deleted) and `gift_sticker_revisions` every state each sticker has had, append-only, so a gift records the revision it was bought at; both written only by admin_save_gift_sticker, service role only, nothing about members. The Gift Coin conversion rules live in the `settings` row `landing` under `frenzGift`, written only by save_frenz_gift_conversion. `gift_sends` (0293) is one row per sticker gift sent in a chat: sender, recipient, conversation, the sticker and the revision it was bought at, the price, the recipient's share, the commission, the hold and the rules and sticker snapshots, with the ledger rows it wrote; append-only except its status (pending, released, reversed), written only by the gift functions, readable by its sender and recipient. The gifting rules live in the same landing row under `frenzGift.gifting`, written only by save_frenz_gift_gifting. `gift_notifications` (0294) is the outbox of gift-received notifications: one row per gift and channel (push, email) with a delivery status, an attempt count and a reason code — no content — written with the gift and moved only by the server. The digital code store (0351): `store_suppliers` and `store_products` are the supplier switches and the catalogue (wholesale cost, retail price, redemption country); `store_orders` is one row per code a member bought from the Frenz Coin wallet — the product snapshot, the price, the status, the supplier order id and the recorded supplier cost — its coins reserved, settled or refunded on the same ledger; `store_order_codes` holds the delivered code as AES-256-GCM ciphertext written by the server, opened only for the buyer or an admin; `store_code_access_log` records every such opening; `store_order_events` is the step-by-step processing log and `store_supplier_events` the supplier webhook deliveries; `store_supplier_balance_snapshots`, `store_supplier_fundings` (admin-recorded top-ups, verified only with evidence) and `bachs_balance_snapshots` are operator finance. Airtime, data and bills (0358) are `store_orders` rows of kind `topup`: no catalogue row and no code, but the service, the recipient (a phone number in E.164 or an account number, the member's own entry) and the operator; written only by store_reserve_topup after the server re-read and re-priced the plan at DT One. All service role only.",
    tables: ["ai_jobs", "ai_usage_daily", "ai_guest_links", "ai_balances", "ai_balance_ledger", "ai_topup_attempts", "ai_product_balances", "ai_product_ledger", "ai_job_events", "ai_provider_health", "ai_free_entitlements", "ai_free_uses", "ai_device_associations", "ai_subscriptions", "ai_credit_ledger", "ai_provider_runs", "ai_audio_assets", "ai_tta_free_usage", "ai_voice_clones", "ai_vc_free_usage", "ai_feature_included_usage", "payment_provider_events", "bachs_checkouts", "bachs_virtual_accounts", "bank_transfer_deposits", "bank_transfer_payers", "payment_provider_settings", "plan_renewals", "plan_billing_reviews", "share_links", "referral_attributions", "reward_profiles", "reward_events", "withdrawal_requests", "reward_config", "ai_plan_survey_responses", "quest_progress", "quest_event_log", "wallet_accounts", "credit_transfers", "wallet_topup_reversals", "platform_fee_ledger", "coin_transfers", "coin_deposits", "coin_deposit_reversals", "crypto_deposit_claims", "coin_purchases", "apple_iap_transactions", "coin_restricted_spends", "store_suppliers", "store_products", "store_orders", "store_order_codes", "store_code_access_log", "store_order_events", "store_supplier_events", "store_supplier_balance_snapshots", "store_supplier_fundings", "bachs_balance_snapshots", "coin_autorenewals", "coin_transfer_corrections", "coin_notification_claims", "admin_coin_fundings", "admin_coin_deductions", "fgc_conversions", "gift_stickers", "gift_sticker_revisions", "gift_sends", "gift_notifications", "admin_funding_alerts", "ai_weekly_awards", "affiliate_accounts", "affiliate_commissions", "reward_recompute_log", "follower_milestone_checks"],
    storage: ["relational", "object"],
  },
  {
    id: "configuration",
    name: "Configuration",
    owner: "lib/platform",
    description: "Runtime configuration: feature flags, experiments, global settings and the config change log. `settings` also holds admin-edited content that is read when a page renders — e.g. key `ai_showcase`, the Frenz AI welcome carousel (0182), whose images live in the PUBLIC `ai-showcase` bucket as pre-sized webp copies.",
    tables: ["feature_flags", "experiments", "settings", "config_audit_log"],
    storage: ["relational", "cache", "object"],
  },
  {
    id: "audit",
    name: "Audit",
    owner: "lib/security",
    description: "The immutable security audit trail.",
    tables: ["security_audit_log"],
    storage: ["relational"],
  },
];

export function getDataDomains(): DataDomain[] {
  return DATA_DOMAINS;
}

/** Every catalogued table, flattened. */
export function allCatalogedTables(): string[] {
  return DATA_DOMAINS.flatMap((d) => d.tables);
}
