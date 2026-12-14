/**
 * Notification Registry — the single declared source for every notification the
 * platform can raise. The brief's "Notification Registry™", made real.
 *
 * ── Why this exists / what it consolidates ────────────────────────────────────
 *
 * Notification behaviour used to live in FOUR parallel structures in
 * `lib/social/notifications.ts`: a `NotificationType` union, a `CATEGORY_BY_TYPE`
 * map, three grouping `Set`s, and a badge-exclusion list. Adding a type meant
 * editing four places and hoping they agreed. This registry is now the one place;
 * the union, the category map, the grouping sets and the badge rule are all
 * DERIVED from it, and `notifications.ts` re-exports them so no caller changed.
 *
 * Behaviour is preserved exactly (pinned by `notifications-registry.test.ts`),
 * including the two deliberate quirks that were previously implicit:
 *   - `system` / `admin_broadcast` are `categoryMutable: false` — muting a category
 *     never hides them (they were simply omitted from the old map).
 *   - `message` / `message_reaction` are `countsToBadge: false` — they have their
 *     own inbox badge, so they don't inflate the bell's number.
 *
 * The DB `type` check constraint (migrations 0018/0059) is the storage-side mirror;
 * keep them in step when adding a type.
 */

/** Notification Center tab categories. */
export type NotificationCategory =
  | "social"
  | "downloads"
  | "community"
  | "news"
  | "premium"
  | "security"
  | "system";

/** How the Notification Center collapses duplicates for a type. */
export type NotificationGroupBy = "post" | "together" | "conversation";

export interface NotificationDef {
  /** Stable snake_case id — the `type` stored in the notifications table. */
  id: string;
  /** Short human label. */
  label: string;
  category: NotificationCategory;
  /** Collapse rule in the grouped view. Omitted ⇒ not collapsed (grouped by id). */
  group?: NotificationGroupBy;
  /** Counts toward the topbar bell's numeric badge. Default true. */
  countsToBadge?: boolean;
  /** Can category muting hide it in-app? Default true. */
  categoryMutable?: boolean;
}

export const NOTIFICATIONS = [
  /* ── social ── */
  { id: "follow", label: "Followed you", category: "social", group: "together" },
  { id: "like", label: "Liked your post", category: "social", group: "post" },
  { id: "love", label: "Loved your post", category: "social", group: "post" },
  { id: "comment", label: "Commented", category: "social", group: "post" },
  { id: "reply", label: "Replied", category: "social", group: "post" },
  { id: "mention", label: "Mentioned you", category: "social", group: "post" },
  { id: "tag", label: "Tagged you", category: "social" },
  { id: "quote", label: "Quoted your post", category: "social", group: "post" },
  { id: "repost", label: "Reposted", category: "social", group: "post" },
  { id: "repost_engagement", label: "Engagement on your repost", category: "social", group: "post" },
  { id: "reshare", label: "Reshared your media", category: "social" },
  { id: "comment_reaction", label: "Reacted to your comment", category: "social", group: "post" },
  { id: "share", label: "Shared your post", category: "social", group: "post" },
  { id: "save", label: "Saved your post", category: "social", group: "post" },
  /*
    A member's own WALLPAPER, engaged with (2026-10-04, migration 0180).

    🔴 Their own types rather than `like` / `save` reused, for the reason the AI
    deposit types above give: a borrowed event type inherits its label AND its
    destination. `like` reads "Liked your post" and deep-links to a post; a
    wallpaper is neither. `wallpaper_download` has no post-side equivalent at
    all — it is the metric an uploader most wants to hear about and the only one
    carrying no operator boost.

    Grouped `together`: a popular wallpaper can collect a hundred of these in a
    day, and a Notification Center listing them one by one is a feature that
    makes people turn notifications off.
  */
  { id: "wallpaper_like", label: "Liked your wallpaper", category: "social", group: "together" },
  { id: "wallpaper_save", label: "Saved your wallpaper", category: "social", group: "together" },
  { id: "wallpaper_download", label: "Downloaded your wallpaper", category: "social", group: "together" },
  { id: "profile_view", label: "Viewed your profile", category: "social", group: "together" },
  { id: "invite", label: "Invited you", category: "social" },
  { id: "milestone", label: "Milestone reached", category: "social" },
  { id: "friend_request", label: "Friend request", category: "social" },
  { id: "friend_accepted", label: "Friend request accepted", category: "social" },
  { id: "friend_reminder", label: "Friend reminder", category: "social" },
  // Feature 19 Part 12 (0226): the Professional Network. In-app only, never a push.
  { id: "pro_request", label: "Professional connection request", category: "social" },
  { id: "pro_accepted", label: "Professional connection confirmed", category: "social" },
  { id: "pro_recommendation", label: "Wrote you a recommendation", category: "social" },
  // Feature 19 Part 13 (0227): creator memberships. A new member or subscriber also pushes and emails (lib/sub/notify.ts).
  { id: "member_joined", label: "Joined your membership", category: "social" },
  { id: "membership_update", label: "Membership update", category: "social" },
  // 0227 (owner 2026-10-11): a viewer pressed a screenshot shortcut on a subscriber-only post. Pushes; Block or Ignore on the card.
  { id: "sub_capture", label: "Screenshot of your private post", category: "social" },
  { id: "message", label: "New message", category: "social", group: "conversation", countsToBadge: false },
  { id: "message_reaction", label: "Reacted to your message", category: "social", group: "conversation", countsToBadge: false },
  { id: "message_mention", label: "Mentioned you in chat", category: "social", group: "conversation" },
  /* ── downloads ── */
  { id: "download_complete", label: "Download complete", category: "downloads" },
  { id: "download_failed", label: "Download failed", category: "downloads" },
  { id: "download_ready", label: "Download ready", category: "downloads" },
  { id: "processing_finished", label: "Processing finished", category: "downloads" },
  /* ── community ── */
  { id: "community_invite", label: "Community invite", category: "community" },
  { id: "community_accepted", label: "Community request accepted", category: "community" },
  { id: "community_announcement", label: "Community announcement", category: "community" },
  { id: "community_event", label: "Community event", category: "community" },
  /* ── news ── */
  { id: "news_breaking", label: "Breaking news", category: "news" },
  { id: "news_trending", label: "Trending now", category: "news" },
  { id: "news_following", label: "From who you follow", category: "news" },
  { id: "news_recommended", label: "Recommended for you", category: "news" },
  /* ── premium ── */
  { id: "subscription_activated", label: "Subscription activated", category: "premium" },
  { id: "payment_successful", label: "Payment successful", category: "premium" },
  /*
    Frenz AI deposits (2026-09-13). Their OWN types, not `payment_successful`
    borrowed: a borrowed event type inherits its label AND its destination —
    "Payment successful" is a subscription event that deep-links to
    /account/plan, and a top-up belongs on /ai/usage. A failure gets its own
    type for the same reason: "Payment successful" announcing a decline is
    exactly the bug that rule exists for.
  */
  { id: "ai_deposit_successful", label: "AI deposit received", category: "premium" },
  // 0187: rewards, referrals and withdrawals
  { id: "reward_earned", label: "Credits earned", category: "premium" },
  { id: "referral_reward", label: "Referral reward", category: "premium" },
  { id: "withdrawal_update", label: "Withdrawal update", category: "premium" },
  { id: "ai_deposit_failed", label: "AI deposit failed", category: "premium" },
  /*
    Frenz Coin (closeout, migration 0283 adds them to the notifications type check). Their OWN types for the same
    reason the AI deposits have theirs: a borrowed type inherits another product's label and destination.
  */
  { id: "coin_deposit_update", label: "Frenz Coin deposit", category: "premium" },
  { id: "coin_transfer_received", label: "Frenz Coin received", category: "premium" },
  { id: "coin_transfer_sent", label: "Frenz Coin sent", category: "premium" },
  { id: "coin_withdrawal_update", label: "Frenz Coin withdrawal", category: "premium" },
  { id: "coin_pin_security", label: "Transaction PIN changed", category: "security" },
  // 0351: a digital code order delivered, or its coins returned
  { id: "store_order_update", label: "Digital code order", category: "premium" },
  { id: "renewal_reminder", label: "Renewal reminder", category: "premium" },
  { id: "premium_expiring", label: "Premium expiring", category: "premium" },
  /* ── security ── */
  { id: "security_login", label: "New sign-in", category: "security" },
  { id: "security_new_device", label: "New device", category: "security" },
  { id: "security_password", label: "Password changed", category: "security" },
  { id: "security_2fa", label: "Two-factor enabled", category: "security" },
  { id: "security_suspicious", label: "Suspicious activity", category: "security" },
  { id: "security_recovery", label: "Recovery updated", category: "security" },
  { id: "security_2fa_disabled", label: "Two-factor disabled", category: "security" },
  { id: "security_recovery_used", label: "Recovery code used", category: "security" },
  { id: "security_passkey_enrolled", label: "Passkey added", category: "security" },
  { id: "security_passkey_removed", label: "Passkey removed", category: "security" },
  /* ── system (categoryMutable:false ⇒ always shown regardless of category prefs) ── */
  /* ── streaks (owner, 2026-08-24: "every streak reminder, lost and all stays
        in notification") ──
     Category "system" rather than "social": a streak is between a member and
     the product, with no actor — and `social` muting is where people silence
     other people's activity, which must not silence their own streak. Not
     grouped: three of these a week at most, and collapsing "you reached 7 days"
     into "you lost your streak" would be nonsense. */
  { id: "streak_reminder", label: "Streak reminder", category: "system" },
  { id: "streak_milestone", label: "Streak milestone", category: "system" },
  { id: "streak_lost", label: "Streak lost", category: "system" },
  { id: "system", label: "System", category: "system", categoryMutable: false },
  { id: "admin_broadcast", label: "Announcement", category: "system", categoryMutable: false },
  { id: "post_under_review", label: "Post under review", category: "system" },
  { id: "moderation_appeal_resolved", label: "Appeal resolved", category: "system" },
  /* ── the engagement engine (0322, lib/notifications/campaigns) ──
     "system" for the three member-and-product nudges, for the streak types' reason: no actor, and
     muting `social` silences other people, which must not decide whether the product may nudge them.
     A chat reminder IS about another person's message (owner 2026-11-03: "chat reminders are social
     notifications"), so it is `social`. Not grouped: at most one of each per spell. */
  { id: "welcome", label: "Welcome", category: "system" },
  { id: "feature_tip", label: "Something to try", category: "system" },
  { id: "come_back", label: "We saved your place", category: "system" },
  { id: "chat_reminder", label: "Unread message reminder", category: "social" },
] as const satisfies readonly NotificationDef[];

/** The union of every declared notification type. */
export type NotificationType = (typeof NOTIFICATIONS)[number]["id"];

/* --------------------------------- derived --------------------------------- */

/**
 * Type → category, but ONLY for category-mutable types — this is the exact shape
 * `mutedTypesFor` consumes to build its exclusion list. `system`/`admin_broadcast`
 * are omitted so category muting can never hide them (the historical behaviour).
 */
// `as const` narrows each entry to its exact literal shape, so members that omit an
// optional field don't expose it on the union — read optionals through NotificationDef,
// where an absent one is simply `undefined`.
export const CATEGORY_BY_TYPE: Partial<Record<NotificationType, NotificationCategory>> =
  Object.fromEntries(
    NOTIFICATIONS.filter((n) => (n as NotificationDef).categoryMutable !== false).map((n) => [n.id, n.category]),
  );

/** A type's category (for display/grouping). Falls back to `system`. */
export function categoryForType(type: NotificationType): NotificationCategory {
  return NOTIFICATIONS.find((n) => n.id === type)?.category ?? "system";
}

/** All types with a given collapse rule (powers the grouped view's Sets). */
export function typesGroupedBy(group: NotificationGroupBy): NotificationType[] {
  return NOTIFICATIONS.filter((n) => (n as NotificationDef).group === group).map((n) => n.id);
}

/** Types excluded from the bell's numeric badge (they have their own badge). */
export function badgeExcludedTypes(): NotificationType[] {
  return NOTIFICATIONS.filter((n) => (n as NotificationDef).countsToBadge === false).map((n) => n.id);
}

/** All declared notifications, in declaration order. */
export function getNotifications(): readonly NotificationDef[] {
  return NOTIFICATIONS;
}
