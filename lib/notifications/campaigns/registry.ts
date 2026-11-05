import type { MemberEmailKind } from "@/lib/email/consent";
import type { EngagementCategory } from "@/lib/notifications/campaigns/prefs";
import type { NotificationType } from "@/lib/platform/notifications-registry";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE ENGAGEMENT CAMPAIGNS — declared once, here (Smart Notification Engine, Phase 1)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner brief 2026-11-03, sections A–E: onboarding, feature discovery, inactivity and the 48-hour chat
 * reminder. Each entry says WHO (its trigger, evaluated by the pure functions in segments.ts), WHAT (the
 * default push and email copy), and through WHICH member choices (its engagement category, its email kind
 * in lib/email/consent.ts, its Notification Center type).
 *
 * 🔴 NOTHING HERE SENDS AND NOTHING HERE IS ON. A campaign runs only once an admin turns it on — a
 * `notification_campaigns` row with status 'active' (0322; no row is seeded, every one starts as draft) —
 * and only from the runner, which is a later phase. The admin's row may override the copy and the local
 * sending window; the trigger and the audience stay here, in reviewed code.
 *
 * Copy rules: short, one clear action, no emoji (the app's standing rule — a push body is plain OS text),
 * every link an in-app path. Brand name: "Frenz".
 */

export type CampaignAudience = "marketing" | "social";
export type CampaignChannel = "push" | "email";
export type CampaignKind = "onboarding" | "discovery" | "inactivity" | "chat_reminder";

/** The four product areas a member can have used — read from existing tables, never a new tracker (see segments.ts). */
export const FEATURES = ["downloads", "ai", "reels", "social"] as const;
export type FeatureKey = (typeof FEATURES)[number];
export type FeatureSegment = "download_only" | "ai_only" | "reels_only" | "social_only" | "unexplored";

export type CampaignTrigger =
  /** The account is between `fromHours` and `toHours` old. `onlyIfNoActivity`: and the member has not been back since the day they joined. */
  | { type: "signup_age"; fromHours: number; toHours: number; onlyIfNoActivity?: boolean }
  /** The member has used exactly the features `segment` names. Only for recently active members, at most once per `cooldownDays`. */
  | { type: "feature_segment"; segment: FeatureSegment | "any"; minAccountAgeDays: number; maxInactiveDays: number; cooldownDays: number }
  /**
   * The member has been away `days` days (their own calendar), and not yet `untilDays` — so a member away six
   * days gets the 5-day message, never the 2-day one late. Once per spell away; nothing is sent from
   * `untilDays` on. Accounts younger than `minAccountAgeHours` are onboarding's.
   */
  | { type: "inactive_days"; days: number; untilDays: number; minAccountAgeHours: number }
  /** A chat message still unread `afterHours` after it was sent, found within `windowHours` of that (a skipped hourly run is caught up). */
  | { type: "chat_unread"; afterHours: number; windowHours: number }
  /** Every member, once per campaign (owner, 2026-11-05: "all old users should receive the push and email once activated"). */
  | { type: "everyone" };

export interface CampaignCopy {
  push: { title: string; body: string; url: string };
  email: { subject: string; heading: string; intro: string; ctaLabel: string; ctaPath: string; illustration: string };
}

export interface CampaignDef {
  /** Stable id: the `notification_campaigns.key` and the ledger's `campaign_key` (0322 checks the shape). */
  key: string;
  kind: CampaignKind;
  /** marketing: the marketing answer (D1), confirmed adults only (D2), daily cap. social: an ordinary optional notification. */
  audience: CampaignAudience;
  /** The member's own push / email / both / neither choice that applies (prefs.ts). */
  category: EngagementCategory;
  /** The Notification Center row a push writes (the owner rule: every push is kept there). */
  notificationType: NotificationType;
  /** How lib/email/consent.ts classifies its email. */
  emailKind: MemberEmailKind;
  /** Push priority through the Attention Engine: low obeys quiet hours and the burst cap, medium obeys quiet hours. */
  priority: "low" | "medium";
  channels: readonly CampaignChannel[];
  trigger: CampaignTrigger;
  /** Send only inside the member's local daytime window (the admin row's, 10:00–20:00 by default). */
  localWindow: boolean;
  copy: CampaignCopy;
}

const BOTH = ["push", "email"] as const;

/* Illustration keys name a picture the email template will draw (a later phase). Each has a text fallback, so a
   blocked image still reads as a complete email. */

export const CAMPAIGNS = [
  /* ── A. Onboarding ─────────────────────────────────────────────────────── */
  {
    key: "onboarding_welcome",
    kind: "onboarding",
    audience: "marketing",
    category: "onboarding",
    notificationType: "welcome",
    emailKind: "welcome",
    priority: "low",
    channels: BOTH,
    // sent right after registration by the sign-up path; the hourly run only catches one it missed
    trigger: { type: "signup_age", fromHours: 0, toHours: 6 },
    localWindow: false,
    copy: {
      push: { title: "Welcome to Frenz", body: "Save videos, create with AI and meet your people. Start here.", url: "/home" },
      email: { subject: "Welcome to Frenz", heading: "Welcome to Frenz", intro: "Save videos from your favourite apps, create with Frenz AI and share with friends, all in one place.", ctaLabel: "Open Frenz", ctaPath: "/home", illustration: "welcome" },
    },
  },
  {
    key: "onboarding_discover",
    kind: "onboarding",
    audience: "marketing",
    category: "onboarding",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    trigger: { type: "signup_age", fromHours: 24, toHours: 48 },
    localWindow: true,
    copy: {
      push: { title: "One day in", body: "Turn a photo into a video with Frenz AI. It takes a minute.", url: "/ai" },
      email: { subject: "Try something new on Frenz", heading: "There is more to Frenz", intro: "Turn a photo into a video, watch Reels and find your friends. Pick one to try today.", ctaLabel: "Explore Frenz", ctaPath: "/home", illustration: "discover" },
    },
  },
  {
    key: "onboarding_inactive_48h",
    kind: "onboarding",
    audience: "marketing",
    category: "onboarding",
    notificationType: "come_back",
    emailKind: "come_back",
    priority: "low",
    channels: BOTH,
    trigger: { type: "signup_age", fromHours: 48, toHours: 72, onlyIfNoActivity: true },
    localWindow: true,
    copy: {
      push: { title: "Your Frenz is ready", body: "Paste any video link and save it in seconds.", url: "/" },
      email: { subject: "Your Frenz account is ready", heading: "Pick up where you left off", intro: "Paste a link from TikTok, Instagram or YouTube and save the video in seconds.", ctaLabel: "Save a video", ctaPath: "/", illustration: "download" },
    },
  },

  /* ── B. Feature discovery ──────────────────────────────────────────────── */
  {
    key: "discover_after_downloads",
    kind: "discovery",
    audience: "marketing",
    category: "feature_tips",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    trigger: { type: "feature_segment", segment: "download_only", minAccountAgeDays: 3, maxInactiveDays: 1, cooldownDays: 14 },
    localWindow: true,
    copy: {
      push: { title: "Made for your saves", body: "Bring a saved photo to life with Frenz AI.", url: "/ai" },
      email: { subject: "Your saves can do more", heading: "Create with Frenz AI", intro: "Turn a photo into a short video, or give a clip a new voice. Your first creation takes a minute.", ctaLabel: "Try Frenz AI", ctaPath: "/ai", illustration: "ai" },
    },
  },
  {
    key: "discover_after_ai",
    kind: "discovery",
    audience: "marketing",
    category: "feature_tips",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    trigger: { type: "feature_segment", segment: "ai_only", minAccountAgeDays: 3, maxInactiveDays: 1, cooldownDays: 14 },
    localWindow: true,
    copy: {
      push: { title: "Share what you made", body: "Post your creation and see what friends think.", url: "/friends/discover" },
      email: { subject: "Your creations deserve an audience", heading: "Share it with friends", intro: "Find people you know on Frenz and post what you create.", ctaLabel: "Find friends", ctaPath: "/friends/discover", illustration: "social" },
    },
  },
  {
    key: "discover_after_reels",
    kind: "discovery",
    audience: "marketing",
    category: "feature_tips",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    trigger: { type: "feature_segment", segment: "reels_only", minAccountAgeDays: 3, maxInactiveDays: 1, cooldownDays: 14 },
    localWindow: true,
    copy: {
      push: { title: "Keep the ones you love", body: "Save any video to your phone with one link.", url: "/" },
      email: { subject: "Save the videos you love", heading: "Keep it forever", intro: "Paste a link from any app and keep the video on your phone, no watermark.", ctaLabel: "Save a video", ctaPath: "/", illustration: "download" },
    },
  },
  {
    key: "discover_after_social",
    kind: "discovery",
    audience: "marketing",
    category: "feature_tips",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    trigger: { type: "feature_segment", segment: "social_only", minAccountAgeDays: 3, maxInactiveDays: 1, cooldownDays: 14 },
    localWindow: true,
    copy: {
      push: { title: "Something to watch", body: "Reels picked for you are waiting.", url: "/reels" },
      email: { subject: "Reels picked for you", heading: "Watch something new", intro: "Short videos from creators like the people you follow.", ctaLabel: "Watch Reels", ctaPath: "/reels", illustration: "reels" },
    },
  },
  {
    key: "discover_unexplored",
    kind: "discovery",
    audience: "marketing",
    category: "feature_tips",
    notificationType: "feature_tip",
    emailKind: "feature_tip",
    priority: "low",
    channels: BOTH,
    // the runner points the link at the first feature the member has not tried (segments.ts suggestFeature)
    trigger: { type: "feature_segment", segment: "unexplored", minAccountAgeDays: 7, maxInactiveDays: 1, cooldownDays: 21 },
    localWindow: true,
    copy: {
      push: { title: "Have you tried this?", body: "There is a part of Frenz you have not opened yet.", url: "/home" },
      email: { subject: "A part of Frenz you have not tried", heading: "One more thing to try", intro: "You have found your way around Frenz. Here is something you have not opened yet.", ctaLabel: "Take a look", ctaPath: "/home", illustration: "discover" },
    },
  },

  /* ── C. Inactivity — 2, 5, 10, 21 days, then 30, 60, 90, 120 and 150 (owner decision D3, 2026-11-03).
        Each band ends where the next begins, so once a higher milestone is reached a lower one is never sent
        late; nothing is sent from 180 days away (the last band ends there). ── */
  ...(
    [
      [2, 5, "We saved your place", "Your saves and chats are right where you left them."],
      [5, 10, "It has been a few days", "See what your friends shared while you were away."],
      [10, 21, "Frenz misses you", "New Reels and new ways to create are waiting."],
      [21, 30, "Still here for you", "Everything you saved is still here. Come take a look."],
      [30, 60, "A lot is new on Frenz", "Come see what changed while you were away."],
      [60, 90, "Your Frenz is waiting", "Your saves, friends and chats are all still here."],
      [90, 120, "It has been a while", "New ways to save, create and share have arrived."],
      [120, 150, "Come back to Frenz", "Everything you saved is still here when you are ready."],
      [150, 180, "We kept your place", "Your account and saves are still here. Pick up any time."],
    ] as const
  ).map(
    ([days, untilDays, title, body]) =>
      ({
        key: `come_back_${days}d`,
        kind: "inactivity",
        audience: "marketing",
        category: "come_back",
        notificationType: "come_back",
        emailKind: "come_back",
        priority: "low",
        channels: BOTH,
        trigger: { type: "inactive_days", days, untilDays, minAccountAgeHours: 72 },
        localWindow: true,
        copy: {
          push: { title, body, url: "/home" },
          email: { subject: title, heading: title, intro: body, ctaLabel: "Open Frenz", ctaPath: "/home", illustration: "come_back" },
        },
      }) as const,
  ),
  /* ── E. The chat reminder — social, not marketing (owner, 2026-11-03) ─────── */
  {
    key: "chat_reminder_48h",
    kind: "chat_reminder",
    audience: "social",
    category: "chat_reminders",
    notificationType: "chat_reminder",
    emailKind: "chat_reminder",
    // medium: held by quiet hours and Do Not Disturb, never by the low-tier burst cap
    priority: "medium",
    channels: BOTH,
    // direct and secret chats, and a group only where the unread message mentions the member (segments.ts)
    trigger: { type: "chat_unread", afterHours: 48, windowHours: 24 },
    localWindow: false,
    copy: {
      // the runner puts the sender's name in the title and the exact chat in the link; never the message text
      push: { title: "You have an unread message", body: "Someone is waiting for your reply.", url: "/messages" },
      email: { subject: "You have an unread message on Frenz", heading: "A message is waiting for you", intro: "Someone sent you a message two days ago that you have not read yet.", ctaLabel: "Open the chat", ctaPath: "/messages", illustration: "chat" },
    },
  },
] as const satisfies readonly CampaignDef[];

export type CampaignKey = (typeof CAMPAIGNS)[number]["key"];

export function campaignByKey(key: string): CampaignDef | null {
  return (CAMPAIGNS as readonly CampaignDef[]).find((c) => c.key === key) ?? null;
}

/** The key shape 0322 enforces on both campaign tables. */
export const CAMPAIGN_KEY_RE = /^[a-z][a-z0-9_]{2,47}$/;
