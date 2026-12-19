import { exportableDomains } from "./registry";

/**
 * Which column ties each row to a person — and which tables must never be
 * exported at all.
 *
 * ── Why this file exists ─────────────────────────────────────────────────────
 * `registry.ts` decides which DOMAINS a member may take with them. That is not
 * enough to actually build an export, because every table names its owner
 * differently: `publisher_id`, `author_id`, `follower_id`, `owner_id`,
 * `muter_id`, or just `id`. A generic exporter has to be told.
 *
 * Every entry below was READ OUT OF THE MIGRATIONS rather than guessed — each
 * one is a column with a real `references auth.users` foreign key. Guessing
 * here does not fail loudly; it either returns nothing (a silently empty
 * section) or, far worse, returns somebody else's rows.
 *
 * ── The two lists are exhaustive, and that is the point ──────────────────────
 * Every table in every exportable domain appears in exactly one of `OWNER_COLUMN`
 * or `NOT_EXPORTED`, and `tables.test.ts` fails when one appears in neither.
 * That is what makes the export's completeness structural: a new table lands in
 * a catalogued domain, the test goes red, and somebody has to make a decision
 * about it. The old hand-written export could not fail that way, which is how it
 * came to cover nine tables out of ninety-four.
 */

/**
 * 🔴 Material that must NEVER leave the server, even to its owner.
 *
 * This is the most important list in the file. An account export is a plain
 * file that lands in a Downloads folder, gets synced to a cloud drive, and is
 * sometimes forwarded to whoever asked for it. Recovery codes, encryption keys
 * and PIN material in that file turn a data-portability feature into a
 * credential-disclosure feature — the request is legitimate and the outcome is
 * a compromised account.
 *
 * "It is their own data" is true and is not the test. The test is whether
 * handing it over in this form makes them safer or less safe.
 */
export const SECRET_TABLES: Record<string, string> = {
  mfa_recovery_codes: "One-time codes that bypass two-factor sign-in. Exporting them would put working account keys in a file.",
  security_pin: "Your PIN material. The same reasoning as recovery codes.",
  coin_pins: "Your Frenz Coin transaction PIN material (0282). The same reasoning as recovery codes.",
  coin_pin_attempts: "Frenz Coin PIN attempt records (0282): security counters, short-lived and meaningless outside a live check.",
  coin_pin_resets: "Frenz Coin PIN reset codes (0282): one-time secrets, even hashed — the same reasoning as recovery codes.",
  history_pins: "Your Private History PIN material (0354). The same reasoning as recovery codes.",
  history_pin_attempts: "Private History PIN attempt records (0354): security counters, short-lived and meaningless outside a live check.",
  history_pin_resets: "Private History PIN reset codes (0354): one-time secrets, even hashed — the same reasoning as recovery codes.",
  history_private_sessions: "Private History unlock sessions (0354): hashed browser tokens. Exporting them would describe live access to private items.",
  admin_lock_credentials: "An administrator's dashboard password and PIN material (0301). The same reasoning as recovery codes.",
  admin_lock_attempts: "Admin dashboard lock attempt records (0301): security counters, short-lived and meaningless outside a live check.",
  admin_lock_sessions: "Admin dashboard unlock sessions (0301): hashed browser tokens. Exporting them would describe live access to the dashboard.",
  admin_lock_links: "Admin dashboard setup and PIN-reset links (0301): one-time secrets, even hashed — the same reasoning as recovery codes.",
  coin_notification_claims: "Frenz Coin notification keys (0283): bookkeeping that stops a notification being sent twice — no content, nothing about you.",
  /* 0351: a delivered gift card code is a bearer instrument — anyone holding the file could spend it. It stays in the app (Wallet → Digital codes), where only you can open it. */
  store_order_codes: "Delivered digital codes (0351), encrypted: a code is spendable by whoever holds it, so it is opened only inside Frenz, never written to an export file.",
  user_encryption_keys: "Private keys for end-to-end encrypted chats. Exporting them would let anyone holding the file read those conversations.",
  webauthn_credentials: "Passkey material, which is bound to the device that holds it and is meaningless — and dangerous — anywhere else.",
  webauthn_challenges: "Short-lived sign-in challenges. They expire in minutes and mean nothing outside a live sign-in.",
  contact_private_settings: "The server secret that keys contact-matching hashes. With it, the stored hashes could be tested against a list of addresses.",
  pro_trials: "Your Pro free trial record (0332) holds a reusable card authorization that can charge your card. Exporting it would put a working payment credential in a file. Your plan and its dates are in your subscription.",
};

/**
 * Tables in an exportable domain that are still not exported, with the reason.
 *
 * Every reason is shown to the person in the export's own coverage report, so
 * they can see exactly what they did and did not receive. A gap they can read
 * is a very different thing from a gap they cannot.
 */
export const NOT_EXPORTED: Record<string, string> = {
  verification_purchases: "0268: payments for the blue tick sit in the verification domain, which is withheld from a bulk export like the applications themselves; a member's Paystack receipt is their record of the payment.",
  app_bans: "0267: an operator's ban record about a rater (with the device identifiers it matches) — kept by the operator, not part of the person's own data.",
  ...SECRET_TABLES,

  /* Not about any individual — reference rows inside a personal domain. */
  ads: "Ad inventory. Not personal data.",
  /* The self-serve ad platform (0195): admin configuration, not about anyone. */
  ad_platform_settings: "The ad platform switches. Not personal data.",
  ad_formats: "Ad format configuration. Not personal data.",
  ad_placements: "Ad placement configuration. Not personal data.",
  ad_everywhere_prices: "The admin's Promote-a-post price per campaign period (0363). Not personal data.",
  ad_durations: "The campaign lengths on sale. Not personal data.",
  ad_pricing_plans: "The ad price list. Not personal data.",
  ad_promotions: "Ad promotions on offer. Not personal data.",
  ad_slots: "Positions in an ad rotation. Not personal data.",
  ad_blocked_domains: "Destinations ads may not link to. Not personal data.",
  /*
    A campaign belongs to an ADVERTISER, and advertiser_id is not a user column,
    so the generic exporter cannot reach these rows by an owner column. The
    advertiser profile itself IS exported (advertisers.user_id). Exporting the
    campaigns through it is planned with the advertiser app (Part 2) — this
    entry is the honest record of that gap, not a decision that they are not yours.
  */
  ad_campaigns: "Your campaigns are tied to your advertiser profile rather than directly to your account, so they are not in this export yet. They are shown in full in the advertiser area.",
  ad_creatives: "The images, videos and links of your campaigns — tied to the campaign, see ad_campaigns.",
  ad_campaign_events: "The status history of your campaigns — tied to the campaign, see ad_campaigns.",
  ad_campaign_daily_stats: "Daily view and click counts of your campaigns — tied to the campaign, see ad_campaigns.",
  ad_campaign_delivery: "How many guaranteed views a views-based campaign has delivered — tied to the campaign, see ad_campaigns.",
  ad_delivery_adjustments: "Corrections our team made to a campaign's delivered views, with the reason — tied to the campaign, see ad_campaigns.",
  ad_campaign_engagement: "How many likes and shares your campaign's ad got — tied to the campaign, see ad_campaigns.",
  /* Part 8 (0206): traffic-quality internals. None is keyed by a member, and none holds an IP. */
  ad_invalid_daily: "Counts of filtered ad traffic per campaign and day. Not personal data.",
  /* 0325 */
  ad_audience_stats: "Site-wide audience totals shown on the Advertise page. Not personal data.",
  ad_case_studies: "Case studies our team writes for the Advertise page. Not personal data.",
  ad_house_daily: "Daily counts of Frenzsave's own ads per slot. Not personal data.",
  ad_enquiries: "Campaign applications and business enquiries sent from ad.frenzsave.com (0340). Sent without signing in, so not tied to a member account — a request about one goes to the Frenzsave Ads team by email.",
  ad_trial_claims: "The abuse check behind the free first-campaign credit (0325): device and duplicate-account signals for our team. Operator-facing fraud review, like exclusive_affiliate_flags. The credit itself shows on your campaign.",
  ad_referrals: "Which creator referred an advertiser (0325). It names two members together, so it is not one member's to export; the commissions are exported to the creator in ad_referral_commissions.",
  ad_ingest_counters: "Short-lived counters (kept for minutes) that rate-limit ad events. Not personal data.",
  ad_risk_flags: "Admin review flags about ad campaigns — counts only, about campaigns rather than people.",
  ad_private_settings: "The platform's private hashing salt. Not personal data.",
  /* Feature 19 Part 5 (0220): contact discovery internals */
  contact_match_keys: "A keyed hash of your confirmed e-mail address, used only to match contacts. Your address itself is in your account section.",
  contact_match_usage: "A per-day count of contact hashes checked (the anti-abuse cap), deleted after 7 days.",
  affiliate_offers: "Affiliate catalogue. Not personal data.",
  media_assets: "Shared media records, not owned by one member.",
  asset_usage: "Links assets to places they appear. Not personal data.",
  post_media: "Attachments belonging to a post; the post itself is exported.",
  /* 0326 */
  post_draft_media: "The photos and videos of a post you were still composing — part of the draft, see post_drafts.",
  hashtags: "The list of hashtags and how many posts use each. Not personal data.",
  post_hashtags: "Which hashtags a post uses — it follows the post, which is exported.",
  post_mentions: "Who a post mentions — it follows the post, which is exported.",
  post_tagged_users: "Who a post tags — it follows the post, which is exported.",
  post_media_tags: "Where people are tagged on a post's photo — it follows the post, which is exported.",
  locations: "A shared list of places posts can name. Not personal data.",
  media_jobs: "A queue for turning a post's edits into its final files. Not personal data.",
  sub_balances: "Your private post balance is a running total of sub_ledger, which is exported; it is not a separate fact.",
  exclusive_affiliate_clicks: "Counts of visits to an affiliate link (0317): which link, when, and the visitor once signed in. Bookkeeping for attribution; the commissions it led to are exported in exclusive_affiliate_commissions.",
  exclusive_affiliate_attributions: "Which affiliate referred a subscriber to a creator (0317). It names a subscriber and an affiliate together, so it is not one member's to export; the commissions are exported to the affiliate in exclusive_affiliate_commissions.",
  exclusive_affiliate_flags: "Admin review flags on affiliate commissions (0317). Operator-facing fraud review, not the member's to read.",
  exclusive_affiliate_retry: "A queue of commission steps for the background sweep, keyed by purchase (0318). Not personal data.",
  sub_fanout_jobs: "The send queue for a creator's announcement or private-post alerts (0251): counts and a cursor. The announcements themselves are in creator_notes, which is exported.",
  sub_fanout_deliveries: "Bookkeeping that stops one alert being sent to you twice (0251). The alerts themselves are in your notifications, which are exported.",
  sub_membership_reminders: "Bookkeeping that stops a renewal reminder being sent twice (0250). The reminders themselves are in your notifications, which are exported.",
  profile_visits: "Counts for a creator's analytics (0265): one row per visitor per day to their profile — a signed-in visitor by id, a guest by a daily one-way hash. It records nothing you did beyond opening the page, and is not part of your own data.",
  sub_post_views: "Counts for a creator's analytics (0265): that an exclusive post was opened, once per viewer per day. The posts and your subscriptions themselves are exported.",
  message_request_notices: "Bookkeeping that stops a message request being announced to you more than once per chat (0295): who, which chat and when, no content. Your message-request choices are in notification_settings, which is exported.",
  message_email_sends: "Bookkeeping that stops a busy chat emailing you once per message (0262): when each chat last emailed you. Your email choice itself is in notification_settings, which is exported.",
  email_unsubscribe_tokens: "Only a one-way hash of the secret in your unsubscribe links (0253), so they can be checked without storing a usable link. Your optional-email choice itself is in notification_settings, which is exported.",
  follower_milestone_checks: "When each follower milestone was last checked (0255), so the check runs at most daily. The milestone rewards themselves are in reward_events, which is exported.",
  memory_people: "The friends on each of your memories. Exported inside each memory (memories.people) rather than as raw ids.",
  memory_media: "References from your memories to existing posts and media. Exported inside each memory.",
  memory_versions: "Earlier versions of your memories. Exported through the Memories export on /memories; the current version is in memories.",
  memory_collection_items: "Which memories are in each collection — part of memory_collections, which is exported.",
  sub_post_media: "The private files of a subscriber-only post, keyed by the post. The post is exported; the files stay in private storage and are never given a public link.",
  financial_audit_log: "The operator's audit trail of money decisions. It carries admin ids and internal references that are not the member's to read; every money fact about you is exported through sub_purchases, sub_ledger and withdrawal_requests.",
  /* Keyed by job, not by person: the operator-facing audit trail of what the
     BACKGROUND did to an AI job (webhook, finalization attempts, push, refund,
     an operator's recovery action). It carries provider and operator ids that
     are not the member's; the job itself is exported (0156). */
  ai_job_events: "Background audit trail belonging to an AI job; the job itself is exported with its outcome.",
  /* One row per provider model: the circuit breaker's failure streak and pause (0158). Vendor state, no member data. */
  ai_provider_health: "Provider health for the AI circuit breaker. Not personal data.",
  /* One row per verified payment-provider webhook delivery (0186): provider, event id, type, our reference. The payment it concerns is exported with the member's top-ups and statement. */
  payment_provider_events: "Payment-provider delivery log keyed by event id; the payment itself is exported with the statement.",
  bachs_virtual_accounts: "The Frenz Bachs bank account number (0357); not about any member.",
  bank_transfer_deposits: "Bank transfers into the Frenz account (0357); the member's own credited transfers are exported with the wallet statement.",
  bank_transfer_payers: "A sending bank account matched to a member (0357); exported with the wallet statement.",
  bachs_checkouts: "Our payment reference mapped to the Bachs checkout id (0349); provider ids only, the payment itself is exported with the statement.",
  payment_provider_settings: "Operator payment-provider configuration (keys, webhook secret, switches) — about no member; never exported.",
  /* 0274: the renewal ledger and the admin review queue for Flutterwave plans. The plan itself (period, status) is exported with the member's subscription. */
  plan_renewals: "Renewal ledger keyed by the provider's transaction id; the member's plan and period are exported with their subscription.",
  plan_billing_reviews: "Operator review queue for plan billing (reasons, ids, amounts) — an internal work list, not the member's data.",
  /* 0278: the counter-entry of every transfer fee — the platform's fee income. The fee itself is on the member's own ledger (ai_product_ledger, kind transfer_fee), which is exported. */
  platform_fee_ledger: "The platform's fee-income ledger (0278). Each fee you paid is exported on your own wallet ledger.",
  /* 0351: the digital code store. Your orders are exported (store_orders); the rest is the operator's catalogue, supplier finance and audit trail. */
  store_suppliers: "The store's supplier list and switches (0351) — about no member.",
  store_products: "The store catalogue (0351) — about no member.",
  store_order_events: "Step-by-step processing log of an order (0351) — supplier answers for operators; the order itself is exported.",
  store_code_access_log: "Who opened a delivered code and when (0351) — a security audit log; your orders are exported.",
  store_supplier_events: "Supplier webhook delivery log (0351) — supplier ids only, about no member.",
  store_supplier_balance_snapshots: "Supplier prepaid balance readings (0351) — operator finance, about no member.",
  store_supplier_fundings: "Supplier top-ups recorded by an admin (0351) — operator finance, about no member.",
  bachs_balance_snapshots: "Bachs merchant balance readings (0351) — operator finance, about no member.",
  reward_config: "The operator's reward rules (one row, a mirror of the admin settings) - about nobody.",
  // 0291: the gift sticker catalogue and its history - written by administrators, about nobody (a gift a member sends or receives is on their own records)
  gift_stickers: "The gift sticker catalogue (names, prices, artwork). Not personal data.",
  // 0294: delivery bookkeeping for gift notifications — a status and a reason code, no content (the gift itself is on your records)
  gift_notifications: "Gift notification delivery status (0294): bookkeeping that stops a notification being sent twice — no content.",
  gift_sticker_revisions: "The history of each gift sticker in the catalogue. Not personal data.",
  poll_options: "Options belonging to a poll; the poll itself is exported.",
  /* Rows belonging to a streak, keyed by `streak_id` rather than by a person —
     the same shape as `post_media` above. The streak itself IS exported, and it
     carries the summary these rows produce (current run, longest run, total
     active days, start date). Their remaining purpose is idempotency: the
     composite primary key is what stops a day being credited twice. */
  streak_daily_activity:
    "Per-day credit ledger belonging to a streak; the streak itself is exported, including the totals these rows produce.",
  /* Same shape and same reasoning as the ledger above: keyed by `streak_id`,
     not by a person, and every fact in it is about a streak that is itself
     exported. It exists so the admin dashboard can answer "how many days were
     lost and restored" — `streaks` overwrites `current_streak` on a break, so
     the length of the ended run survives nowhere else. */
  /* Operational security telemetry about SIGN-IN ATTEMPTS, keyed by email or IP
     rather than by an account — a row exists for addresses that never had one.
     Exporting it would hand anyone who asks a list of which addresses have been
     probed, which is exactly the information the table exists to act on. */
  admin_login_attempts:
    "Failed administrator sign-in attempts, used only to slow password guessing. Not personal data about a member and not tied to an account.",
  streak_events:
    "Record of your streaks ending and being restored, belonging to a streak; the streak itself is exported, including its current and longest run.",
  collection_items: "Membership rows for a collection; the collection is exported.",
  gateway_config: "Payment gateway configuration. Operational, not personal.",
  notification_broadcasts: "Announcements sent to everyone. Not about you.",
  notification_campaigns: "The wording and on/off state of the app's welcome, tip and reminder messages (0322). Not about you.",
  product_waitlist: "Interest in unreleased products; exported with your profile instead.",
  batch_sessions: "One row per Multi-Link batch you ran today, used only to count your daily allowance. It holds no links, no files and nothing about what you downloaded — the downloads themselves are exported through your download history.",
  reward_sessions: "Short-lived reward-download authorizations. They expire in minutes and mean nothing once redeemed; the download itself is exported through your download history.",
  ai_usage_daily:
    "Counters recording how many AI jobs you ran on a given day, used only to enforce the daily allowance. It holds no videos, no filenames and nothing about what you cleaned — the jobs themselves are exported through ai_jobs.",
  ai_guest_links:
    "A link between this browser and your account, recorded once if you used the AI tools before signing up. It is a random identifier and nothing else — no address, no device details, nothing about you — and it exists only so the free daily allowance cannot be doubled by signing up or signing out.",
  ai_balances:
    "Your current prepaid AI balance. It is a running total of the ledger rather than a separate fact, so it is not exported on its own — every change to it is in ai_balance_ledger, which is.",
  ai_product_balances:
    "Your current balance for one paid AI product (Character Replace). Like ai_balances, a running total of its ledger and not a separate fact — every change is in ai_product_ledger, which is exported.",
  ai_free_entitlements:
    "How many complimentary Character Replace creations your account was given and how many are used. A running total of ai_free_uses, which is exported — and a pseudonymous device identifier that is a one-way hash of a cookie, which identifies nobody.",
  app_free_saves:
    "0359: a count of the free saves your account made in the app, kept as one-way hashes of what was saved and of the app's random install id, so the 5 free saves can't be claimed again with a new account. It holds no link, no file, no phone identifier and nothing about you that means anything outside this system; your saves themselves are in the History on your phone.",
  app_reward_sessions:
    "0365: short-lived records that you watched a reward ad before saving in the app (which kind of ad, how many files it covered). They expire in 30 minutes and mean nothing once used; your saves themselves are in the History on your phone.",
  ai_device_associations:
    "A one-way hash of a cookie this browser carried when your account first used Character Replace, kept so the complimentary offer cannot be claimed without limit by making new accounts. It holds no fingerprint, no IP address and nothing about you; it is not personal data in a form that means anything outside this system.",

  /*
    Rows ABOUT you that were written BY someone else. Real personal data, and
    still not ours to hand over in bulk: exporting them would disclose other
    people's actions to you in a form they never agreed to.
  */
  post_download_events: "Who downloaded your posts and when (0297). Same reasoning as post_views — it would identify other people; the total is exported through posts.downloads_count.",
  follow_events: "Unfollows (0297): who stopped following whom. It would identify other people; your own follows are exported through follows.",
  sub_preview_events: "That a member saw a locked exclusive post or tapped Subscribe on it (0297), counted for the creator's funnel. It would identify other people's browsing.",
  post_views: "Who viewed your posts. Exporting it would identify other people's browsing.",
  post_watch_events: "Who watched your posts and for how long. Same reasoning as post_views — exporting it would identify other people's watch behavior; the aggregate (completion_rate) is already exported through posts.",
  sound_plays: "Who played your sounds. Same reasoning as post_views — the total is already exported through sounds.plays_count.",
  post_guest_likes: "Anonymous likes on your posts. There is no identity to return.",
  profile_view_stats: "Aggregate view counts, not a list of viewers.",
  profile_discovery_stats: "Aggregate discovery counts.",

  /*
    Genuinely ambiguous ownership — a symmetric row where neither column is
    "yours". Reported as not exported rather than exported with a coin-flip.
  */
  friendships: "A friendship is one row shared by two people; neither side owns it alone. Your friend list is exported through friend_requests and friend_favorites.",
  admin_coin_deductions: "An operator's working record, with its fraud or usage notes. The amount and date of a deduction are exported on your wallet ledger.",
  user_restrictions: "A restriction is a relationship between two accounts; the half you set is exported through blocks and muted_creators.",
};

/**
 * table → the column holding the owner's user id.
 *
 * Where a table references `auth.users` twice, the column chosen is the one
 * that means "this row is MINE" rather than "this row is ABOUT me", and the
 * choice is noted. `follows` is exported twice, from both sides, because who
 * you follow and who follows you are both facts about you and both are already
 * visible to you in the product.
 */
export const OWNER_COLUMN: Record<string, string> = {
  /* identity */
  profiles: "id",
  handle_history: "user_id", // 0323: the usernames you used before, so old links to you still reach your profile
  account_security_settings: "user_id",
  trusted_devices: "user_id",
  privacy_settings: "user_id",
  age_checks: "user_id", // 0261: your age check — adult or minor and when, never your date of birth
  member_locations: "user_id", // 0344: your country and city, and who may see them
  member_birthdays: "user_id", // 0341: your birthday's month and day (never the year), for the birthday email

  /* Frenz AI — the member own record of what they asked for and what happened. */
  ai_jobs: "user_id",
  /*
    🔴 THE LEDGER IS EXPORTABLE, and it has to be. It is a record of money the
    member paid us and what we did with it — the single most legitimate thing
    anybody could ask to take a copy of. Excluding it would leave a data export
    that says what they made and not what they were charged.

    `ai_balances` is deliberately NOT here: it is a cache of `sum(delta_cents)`
    over the ledger, so exporting it would hand somebody the same fact twice
    and invite the two copies to disagree in their hands.
  */
  ai_balance_ledger: "user_id",
  /*
    Every deposit you attempted — the amount, the currency, and whether it
    succeeded, failed or was abandoned, with the provider's one-line reason.
    Ours to hand over because it is about you and written on your behalf; it
    holds no card details (0151).
  */
  ai_topup_attempts: "user_id",
  ai_weekly_awards: "user_id", // 0218: weekly top-creator prizes you won
  admin_funding_alerts: "user_id", // 0218: the admin notice of your payment — the same facts as your own ai_topup_attempts rows
  /*
    Every movement of a product wallet (0154): a recharge, the charge for a
    job, its refund, an operator's adjustment — with the pricing snapshot the
    charge was made under. About you, written on your behalf, ours to hand over.
  */
  ai_product_ledger: "user_id",
  /* 0167: the AI plan and every credit transaction under it are the member's own record. */
  ai_subscriptions: "user_id",
  ai_credit_ledger: "user_id",
  ai_provider_runs: "user_id",
  // 0170 — the Audio Library and the monthly free characters of Text to Audio
  ai_audio_assets: "user_id",
  ai_tta_free_usage: "user_id",
  ai_feature_included_usage: "user_id",
  share_links: "owner_id",
  referral_attributions: "referred_user_id",
  reward_profiles: "user_id",
  reward_events: "beneficiary_id",
  // 0255: your affiliate status, the commissions you earned, and the one-time rewards update
  affiliate_accounts: "user_id",
  // 0308: the sounds a member saved
  sound_saves: "user_id",
  affiliate_commissions: "affiliate_id",
  // 0317: your Exclusive affiliate application / status, your creator opt-in, and the commissions you earned
  exclusive_affiliates: "user_id",
  exclusive_affiliate_creator_optins: "creator_id",
  exclusive_affiliate_commissions: "affiliate_id",
  // 0325: your referral code for advertisers, and the commissions it earned you
  ad_referral_codes: "user_id",
  ad_referral_commissions: "referrer_id",
  reward_recompute_log: "user_id",
  withdrawal_requests: "user_id",
  // 0190: the optional plan survey - the member's own answers
  ai_plan_survey_responses: "user_id",
  // 0192: your quest progress and the activities that counted toward it
  quest_progress: "user_id",
  quest_event_log: "user_id",
  // 0193: your wallet number, and the transfers you sent (received ones are on your statement)
  wallet_accounts: "user_id",
  credit_transfers: "sender_id",
  // 0278: a refund or chargeback of one of your top-ups, and what it took back from your wallet
  wallet_topup_reversals: "user_id",
  // 0279: the Frenz Coin transfers you sent (received ones are on your wallet ledger)
  coin_transfers: "sender_id",
  // 0280: your Frenz Coin deposits and their holds, and any refund or chargeback of one
  coin_deposits: "user_id",
  coin_deposit_reversals: "user_id",
  coin_autorenewals: "user_id", // 0320: your "renew from my wallet" switches
  crypto_deposit_claims: "user_id", // 0319: your crypto deposits — the address you sent to, your transaction hash, the decision
  coin_purchases: "user_id", // 0347: what you paid for from your wallet (AI credits, the blue tick, ads) and whether it was delivered
  apple_iap_transactions: "user_id", // 0362: your App Store purchases (Apple ids, never card data)
  coin_restricted_spends: "user_id", // 0362: which purchases used coins bought on iPhone or promotional coins
  // 0283: corrections an administrator made to a transfer you sent
  coin_transfer_corrections: "sender_id",
  // 0301: a manual Frenz Coin funding of your wallet by an administrator (the amount, the reason and when)
  admin_coin_fundings: "user_id",
  store_orders: "user_id", // 0351: your digital code orders — product, price, status, reference and dates (never the code)
  // 0290: your conversions between Frenz Coins and Frenz Gift Coins (the ledger rows are on your wallet ledger)
  fgc_conversions: "user_id",
  // 0293: the sticker gifts you sent (gifts you received are on your wallet ledger)
  gift_sends: "sender_id",
  /*
    Voice Cloning (0171). An export carries the member's own facts — the names,
    the dates, the rights record they signed, how much audio each voice was built
    from. `provider_voice_id` is a vendor handle rather than anything about them,
    and is filtered out with the other provider columns.
  */
  ai_voice_clones: "user_id",
  ai_vc_free_usage: "user_id",
  /*
    Every complimentary creation you used (0162): the job, which of your free
    uses it was, the normal price you were NOT charged, and whether it was
    delivered or restored. About you, ours to hand over.
  */
  ai_free_uses: "user_id",

  /* social */
  posts: "publisher_id",
  post_comments: "author_id",
  post_reactions: "user_id",
  post_polls: "owner_id",
  // 0326: posts you were still composing, and the albums you made
  post_drafts: "owner_id",
  albums: "owner_id",
  poll_votes: "user_id",
  comment_reactions: "user_id",
  comment_muted_users: "creator_id",
  reposts: "user_id",
  // Keyed on ACTOR, not on whose repost it was. A member is entitled to the
  // record of what they themselves saw, opened and engaged with; the mirror
  // direction ("everyone who saw your repost") is deliberately not exportable,
  // for the same reason `post_views` is excluded below — it would hand one
  // member a list of other people's browsing. Reach stays a number everywhere,
  // including here.
  repost_attributions: "actor_id",
  // Keyed on the sharer, same reasoning as `reposts` above — a member is
  // entitled to a record of what THEY shared, not a list of everyone who
  // shared their own posts (that stays a count, via posts.shares_count).
  share_events: "sharer_id",
  sounds: "created_by",
  stories: "user_id",
  /*
    Keyed on the VIEWER (migration 0181), the same reasoning as `share_events`
    above: a member is entitled to a record of the stories THEY watched, not a
    list of everyone who watched theirs. The author already reads that list live,
    and it dies with the story — exporting other people's viewing habits under
    this member's name would be handing them someone else's data.
  */
  story_views: "viewer_id",
  // 0288: the reactions THIS member gave — never who reacted to theirs (the story_views reasoning above)
  story_reactions: "reactor_id",
  // 0313: this member's own story settings, and the people THEY hide their stories from (never who hides from them)
  story_settings: "user_id",
  story_hidden_from: "owner_id",
  // 0289: the member's own highlights and the stories kept in them
  story_highlights: "user_id",
  story_highlight_items: "user_id",
  // 0312: the highlights THIS member opened — never who opened theirs (the story_views reasoning above)
  story_highlight_views: "viewer_id",
  // follower_id = accounts you chose to follow. The other side is exported
  // separately as `followers`, see FOLLOW_MIRROR.
  follows: "follower_id",
  follow_requests: "requester_id", // 0217: the requester's own action, like friend_requests
  follower_daily: "user_id", // 0217: your own gained/lost counts — numbers, never who
  blocks: "blocker_id",
  muted_creators: "muter_id",

  /* life memories */
  time_capsules: "user_id",
  journal_entries: "user_id",

  /* profile platform */
  profile_modules: "user_id",
  profile_details: "user_id",
  profile_credentials: "user_id",
  profile_offerings: "user_id",
  profile_widgets: "user_id",
  profile_spaces: "user_id",
  profile_featured: "user_id",
  profile_goals: "user_id",
  profile_events: "user_id",
  profile_event_rsvps: "user_id",
  profile_membership_tiers: "user_id",
  creator_membership_settings: "creator_id", // 0227: your membership page settings
  creator_memberships: "member_id", // 0227: memberships you hold (a creator's members are their own export at /api/members/export)
  graph_history: "user_id", // 0230: your private history of network changes
  memories: "owner_id", // 0229: memories you kept
  memory_collections: "owner_id", // 0229: your memory collections
  memory_reminder_dismissals: "owner_id", // 0229: "on this day" cards and suggestions you dismissed
  sub_purchases: "subscriber_id", // 0227: SUB subscriptions you bought, with price, fee and total
  sub_promotions: "creator_id", // 0277: the promotions you ran on your Exclusive subscription
  sub_ledger: "creator_id", // 0227: every change to your private post earnings
  sub_payout_accounts: "creator_id", // 0227: your saved payout account and auto-withdrawal setting
  sub_posts: "creator_id", // 0227: your subscriber-only posts (captions and dates; files stay in private storage)
  sub_post_likes: "user_id", // 0239: the private posts you liked
  sub_post_comments: "user_id", // 0239: your comments on private posts
  creator_notes: "creator_id", // 0227: notes you wrote for your members
  creator_recognitions: "creator_id", // 0227: recognitions you gave
  creator_sponsors: "creator_id", // 0227: sponsors you disclosed
  creator_feedback: "member_id", // 0227: your private ratings of creators
  profile_repositories: "user_id",
  profile_snapshots: "user_id",
  profile_versions: "user_id",
  profile_appearance: "user_id",
  profile_search_terms: "user_id",
  // Reviews you WROTE. Reviews written about you are the reviewer's words.
  profile_reviews: "author_id",
  profile_team_members: "user_id",

  /* social graph */
  relationship_labels: "owner_id",
  friend_goals: "created_by", // 0222: the bucket-list goals you added
  friendship_timeline_hidden: "owner_id", // 0222: moments you took off a friendship's timeline
  relationship_prefs: "owner_id", // 0223: friends you archived and reconnect nudges you snoozed
  relationship_tags: "owner_id", // 0225: private tags you put on people
  circle_rules: "owner_id", // 0225: your list automation rules
  pro_connections: "requester_id", // 0226: professional connections you asked for (the /network export has both sides)
  pro_recommendations: "author_id", // 0226: recommendations you wrote (the /network export also has the ones about you)
  skill_endorsements: "endorser_id", // 0226: skills you endorsed
  pro_opportunities: "owner_id", // 0226: opportunities you posted
  social_circles: "owner_id",
  circle_members: "owner_id",
  trusted_contacts: "owner_id",
  friend_requests: "sender_id",
  friend_request_ignores: "receiver_id", // 0216: the receiver's own "Ignore"
  friend_favorites: "user_id",

  /* discovery */
  profile_discovery: "user_id",
  contact_matches: "owner_id", // 0220: the contact matches you chose to remember
  people_suggestion_feedback: "viewer_id", // 0221: your answers to People You May Know
  profile_bookmarks: "owner_id",
  profile_bookmark_lists: "owner_id",
  collections: "user_id",

  /* media & downloads */
  downloads: "user_id",
  download_events: "user_id",

  /* monetization */
  subscriptions: "user_id",
  ad_clicks: "user_id",
  ad_impressions: "user_id",
  // 0195: your advertiser profile, and the ads you viewed or tapped while signed in
  advertisers: "user_id",
  ad_events: "user_id",
  // 0197: the prices you were quoted for your campaigns
  ad_payment_quotes: "user_id",
  // 0198: extra days you bought for a running campaign
  ad_campaign_extensions: "user_id",
  // 0246: the ads you liked or shared while signed in (a signed-out like is keyed by an anonymous id, never you)
  ad_campaign_reactions: "user_id",
  // 0241: placements you asked to be told about when a slot opens
  ad_slot_waitlist: "user_id",
  affiliate_clicks: "user_id",
  gateway_impressions: "user_id",
  api_keys: "user_id",
  api_usage: "user_id",

  /* feedback & support */
  app_ratings: "user_id",
  support_threads: "user_id",
  support_messages: "sender_id",

  /* wallpapers */
  wallpapers: "uploaded_by",
  wallpaper_likes: "user_id",
  wallpaper_saves: "user_id",
  wallpaper_comments: "user_id",

  /* notifications */
  notifications: "user_id",
  notification_settings: "user_id",
  notification_sound_prefs: "user_id",
  /* Keyed on `viewer_id` — the person whose export this is, and whose choice
     the row records. Deliberately NOT `target_id`: exporting rows where you are
     the TARGET would hand someone a list of who has notifications switched on
     for them, which is other people's data, not theirs. */
  creator_notification_prefs: "viewer_id",
  push_subscriptions: "user_id",
  push_delivery_log: "user_id",
  // 0322: which welcome, tip and reminder messages were sent to you, by which channel, and when
  notification_campaign_sends: "user_id",

  /* streaks */
  /* Keyed on `user_id`, which also means an ANONYMOUS streak is not exportable
     — correctly so: an anonymous row is addressed only by an httpOnly cookie,
     and there is no verified person to hand it to. It becomes exportable the
     moment it is merged into an account (lib/streaks/engine.ts). */
  streaks: "user_id",

  /* learning */
  learning_progress: "user_id",
  personal_learning_items: "user_id",

  /* audit + misc personal state */
  security_audit_log: "user_id",
  milestone_log: "user_id",
  user_home_preferences: "user_id",
  // FrenzDNA™ — the viewer's own derived interest weights (Feature 15 Part 8).
  user_interest_profile: "user_id",
  user_presence_status: "user_id",
  presence_schedules: "owner_id", // 0224: your focus automations
  presence_history: "owner_id", // 0224: your private status history
  user_stickers: "user_id",
  video_stickers: "creator_id", // 0303: the video stickers you made

  /* Creator Studio™ (Feature 15 Part 9, migration 0140) */
  // The dashboard layout they arranged — entirely their own choices.
  creator_studio_prefs: "user_id",
  // Their calendar: ideas, campaigns and launches they wrote down. As personal
  // as a note, and nobody else's data appears in it.
  content_plan: "user_id",
  /*
    Collaborations they were invited INTO, keyed by the invitee.

    `user_id` rather than `invited_by`: this is the row that says "you worked on
    this post", which is the collaborator's own record of their own work. It
    names whoever invited them, and that is the same shape as `follows` — a
    deliberate, mutually-known approach from another member, not an observation
    about them. The mirror side (people YOU invited) is reachable from the posts
    you own, which are already exported.
  */
  post_collaborators: "user_id",
};

/**
 * The one table exported from BOTH sides.
 *
 * Who you follow and who follows you are two different facts and a person
 * expects both. Kept as an explicit exception rather than a general "export
 * every FK" rule, which would drag in everyone who blocked you.
 */
export const FOLLOW_MIRROR = { table: "follows", column: "following_id", as: "followers" } as const;

export interface ExportPlan {
  /** table → owner column, for everything that will be read. */
  included: { table: string; column: string }[];
  /** table → why it was left out, shown to the person in the file. */
  excluded: { table: string; reason: string }[];
  /** Tables in an exportable domain with no decision at all. Must be empty. */
  undecided: string[];
}

/**
 * What an export will actually cover, derived from the domain catalogue.
 *
 * The export route reads this rather than a list of its own, so adding a table
 * to a catalogued domain changes the export without anybody editing the route.
 */
export function exportPlan(): ExportPlan {
  const included: ExportPlan["included"] = [];
  const excluded: ExportPlan["excluded"] = [];
  const undecided: string[] = [];

  for (const domain of exportableDomains()) {
    for (const table of domain.tables) {
      const column = OWNER_COLUMN[table];
      if (column) {
        included.push({ table, column });
        continue;
      }
      const reason = NOT_EXPORTED[table];
      if (reason) {
        excluded.push({ table, reason });
        continue;
      }
      undecided.push(table);
    }
  }

  included.sort((a, b) => a.table.localeCompare(b.table));
  excluded.sort((a, b) => a.table.localeCompare(b.table));
  return { included, excluded, undecided: undecided.sort() };
}
