import { defaultHrefFor } from "@/lib/notifications/destinations";
import {
  AtSign,
  Bell,
  Bookmark,
  Briefcase,
  Camera,
  CheckCircle2,
  CreditCard,
  Crown,
  Download,
  Eye,
  Flame,
  Hand,
  Heart,
  Lightbulb,
  Megaphone,
  MessageCircle,
  Newspaper,
  PartyPopper,
  Quote,
  Repeat2,
  Reply,
  Share2,
  ShieldAlert,
  SmilePlus,
  Tag,
  Trophy,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";

import { WowSolid } from "@/components/brand/wow-icon";

import type { NotificationCategory, NotificationType } from "@/lib/social/notifications";
import { profilePath } from "@/lib/social/profile-url";

type LucideIcon = typeof Bell;

const ICONS: Partial<Record<NotificationType, LucideIcon>> = {
  follow: UserPlus,
  friend_request: UserPlus,
  friend_accepted: PartyPopper,
  friend_reminder: MessageCircle,
  pro_request: Briefcase,
  pro_accepted: Briefcase,
  pro_recommendation: Quote,
  member_joined: Users,
  membership_update: Crown,
  sub_capture: Camera,
  streak_reminder: Flame,
  streak_milestone: Flame,
  streak_lost: Flame,
  message: MessageCircle,
  message_reaction: SmilePlus,
  message_mention: AtSign,
  // 0322 — the engagement engine: an unread chat is still a chat; the product's own nudges have their own marks
  chat_reminder: MessageCircle,
  welcome: PartyPopper,
  feature_tip: Lightbulb,
  come_back: Hand,
  // Wow is Frenz's signature interaction — its notifications carry the mark.
  like: WowSolid,
  love: Heart,
  comment: MessageCircle,
  reply: Reply,
  mention: AtSign,
  tag: Tag,
  quote: Quote,
  repost: Repeat2,
  reshare: Repeat2,
  repost_engagement: Repeat2,
  comment_reaction: SmilePlus,
  share: Share2,
  save: Bookmark,
  /* The wallpaper trio (0180). Their own glyphs, because their own types:
     a heart for a like, a bookmark for a save, an arrow for a download. */
  wallpaper_like: Heart,
  wallpaper_save: Bookmark,
  wallpaper_download: Download,
  profile_view: Eye,
  invite: Users,
  milestone: Trophy,
  download_complete: CheckCircle2,
  download_failed: XCircle,
  download_ready: Download,
  processing_finished: CheckCircle2,
  community_invite: Users,
  community_accepted: Users,
  community_announcement: Users,
  community_event: PartyPopper,
  news_breaking: Newspaper,
  news_trending: Newspaper,
  news_following: Newspaper,
  news_recommended: Newspaper,
  subscription_activated: Crown,
  payment_successful: CreditCard,
  ai_deposit_successful: CreditCard,
  ai_deposit_failed: XCircle,
  renewal_reminder: CreditCard,
  premium_expiring: Crown,
  security_login: ShieldAlert,
  security_new_device: ShieldAlert,
  security_password: ShieldAlert,
  security_2fa: ShieldAlert,
  security_suspicious: ShieldAlert,
  security_recovery: ShieldAlert,
  security_2fa_disabled: ShieldAlert,
  security_recovery_used: ShieldAlert,
  security_passkey_enrolled: ShieldAlert,
  security_passkey_removed: ShieldAlert,
  admin_broadcast: Megaphone,
  post_under_review: ShieldAlert,
  moderation_appeal_resolved: ShieldAlert,
};

export function iconFor(type: NotificationType): LucideIcon {
  return ICONS[type] ?? Bell;
}

/**
 * Icon-badge tint per category. Monochrome by default (black-line look) — color
 * is reserved for the two categories where it carries real meaning: Premium
 * (gold) and Security (urgent red).
 */
export function tintFor(category: NotificationCategory, type?: NotificationType): string {
  // Milestones are celebratory — the one "social" type worth breaking the
  // monochrome-by-default rule for (Part 8 achievement notifications).
  if (type === "milestone") return "bg-amber-500/15 text-amber-500";
  // Also worth breaking it for — a post under review needs to read as
  // urgent/actionable, not blend into ordinary system chatter.
  if (type === "post_under_review" || type === "moderation_appeal_resolved") return "bg-rose-500/15 text-rose-500";
  switch (category) {
    case "premium":
      return "bg-amber-500/15 text-amber-500";
    case "security":
      return "bg-rose-500/15 text-rose-500";
    default:
      return "bg-secondary text-foreground";
  }
}

/** The action phrase for a notification type (used after the actor name(s)). */
export function verbFor(type: NotificationType): string {
  switch (type) {
    case "follow":
      return "started following you";
    case "friend_request":
      return "sent you a friend request";
    case "friend_accepted":
      return "accepted your friend request 🎉";
    case "friend_reminder":
      return "is ready to chat — say hi 👋";
    case "pro_request":
      return "wants to confirm you worked together";
    case "pro_accepted":
      return "confirmed your professional connection";
    case "pro_recommendation":
      return "wrote you a recommendation to review";
    case "member_joined":
      return "joined your membership";
    case "sub_capture":
      return "took a screenshot of your private post";
    case "membership_update":
      return "— your membership couldn't renew. Top up to keep it";
    case "message":
      return "sent you a message";
    case "message_reaction":
      return "reacted to your message";
    case "message_mention":
      return "mentioned you in a chat";
    case "like":
      return "Wow'd your post";
    case "love":
      return "loved your post";
    case "comment":
      return "commented on your post";
    case "reply":
      return "replied to you";
    case "mention":
      return "mentioned you";
    case "tag":
      return "tagged you";
    case "quote":
      return "quoted your post";
    case "repost":
      return "reposted your post";
    case "repost_engagement":
      return "engaged with the post you reposted";
    case "reshare":
      return "reshared your media";
    case "comment_reaction":
      return "reacted to your comment";
    case "share":
      return "shared your post";
    case "save":
      return "saved your post";
    case "wallpaper_like":
      return "liked your wallpaper";
    case "wallpaper_save":
      return "saved your wallpaper";
    case "wallpaper_download":
      return "downloaded your wallpaper";
    case "profile_view":
      return "viewed your profile";
    case "invite":
      return "invited you";
    case "milestone":
      return "reached a milestone 🎉";
    case "download_complete":
      return "Download complete";
    case "download_failed":
      return "Download failed";
    case "download_ready":
      return "Your download is ready";
    case "processing_finished":
      return "Processing finished";
    case "community_invite":
      return "invited you to a community";
    case "community_accepted":
      return "accepted your request";
    case "community_announcement":
      return "posted an announcement";
    case "community_event":
      return "created an event";
    case "news_breaking":
      return "Breaking news";
    case "news_trending":
      return "Trending now";
    case "news_following":
      // read after the person's name: "Sarah shared something new" (was "News you follow")
      return "shared something new";
    case "news_recommended":
      return "Recommended for you";
    case "subscription_activated":
      return "Your subscription is active";
    case "payment_successful":
      return "Payment successful";
    case "ai_deposit_successful":
      return "Deposit received";
    case "ai_deposit_failed":
      return "Deposit didn't go through";
    case "renewal_reminder":
      return "Renewal reminder";
    case "premium_expiring":
      return "Your Premium is expiring soon";
    case "security_login":
      return "New login to your account";
    case "security_new_device":
      return "New device signed in";
    case "security_password":
      return "Your password was changed";
    case "security_2fa":
      return "Two-factor authentication enabled";
    case "security_suspicious":
      return "Suspicious activity detected";
    case "security_recovery":
      return "Recovery email changed";
    case "security_2fa_disabled":
      return "Two-factor authentication turned off";
    case "security_recovery_used":
      return "A recovery code was used on your account";
    case "security_passkey_enrolled":
      return "A passkey was added to your account";
    case "security_passkey_removed":
      return "A passkey was removed from your account";
    case "admin_broadcast":
      return "Frenz announcement";
    /*
      0322 — the engagement engine. A row written with a push carries the push's own title and body, and the card
      shows those (actor-less types); these are the fallback sentences. A chat reminder has its sender as the actor,
      so it reads "<name> sent you a message you haven't read yet" — never the message itself.
    */
    case "chat_reminder":
      return "sent you a message you haven't read yet";
    case "welcome":
      return "Welcome to Frenz";
    case "feature_tip":
      return "Something new to try on Frenz";
    case "come_back":
      return "Your saves and chats are waiting on Frenz";
    /*
      Streak notifications have NO ACTOR — they are between a member and their
      own habit. `verbFor` is normally appended after an actor name, but these
      types are never rendered that way (notification-card only prefixes an
      actor when `n.actor` exists), so they read as complete sentences and the
      day count rides in `data.streak`.
    */
    case "streak_reminder":
      return "Your streak ends tonight — open Frenz to keep it 🔥";
    case "streak_milestone":
      return "New streak record — keep it going 🔥";
    case "streak_lost":
      return "Your streak ended. Start a new one today 🔥";
    case "post_under_review":
      return "Your post was hidden pending review";
    case "moderation_appeal_resolved":
      return "Your appeal was reviewed";
    default:
      return "sent you a notification";
  }
}

/** Actor-driven social types show avatars + names; the rest are system messages. */
export function isActorType(type: NotificationType): boolean {
  return (
    !type.startsWith("download") &&
    !type.startsWith("security") &&
    // news_following IS about a person (Sarah shared a new reel) — the other news types are not
    (!type.startsWith("news") || type === "news_following") &&
    type !== "subscription_activated" &&
    type !== "payment_successful" &&
    type !== "ai_deposit_successful" &&
    type !== "ai_deposit_failed" &&
    type !== "renewal_reminder" &&
    type !== "premium_expiring" &&
    type !== "processing_finished" &&
    type !== "milestone" &&
    type !== "system" &&
    type !== "admin_broadcast" &&
    type !== "post_under_review" &&
    type !== "moderation_appeal_resolved" &&
    // 0322: between a member and the product — no actor (a chat reminder keeps its sender, above)
    type !== "welcome" &&
    type !== "feature_tip" &&
    type !== "come_back"
  );
}

/**
 * A destination that IS the thing the notification is about — a post, a chat, a wallpaper — so tapping goes there.
 * Anything else (a dashboard, the feed, a settings page) is where the notification POINTS, not what it says.
 */
export function isContentHref(href: string | null | undefined): boolean {
  return !!href && /^\/(p\/|messages\/|wallpapers\?w=)/.test(href);
}

/** The full view of one notification (app/(app)/notifications/[id]). */
export const notificationDetailHref = (id: string) => `/notifications/${encodeURIComponent(id)}`;

/** Deep link for a notification — shared by the bell, live toast and cards. */
export function hrefFor(n: {
  /** The notification's id. With it, a notification that is not about a post / chat / person opens in FULL. */
  id?: string;
  type: NotificationType;
  actor: { handle: string } | null;
  postId: string | null;
  conversationId?: string | null;
  /** Server-resolved destination — see lib/notifications/destinations.ts. */
  href?: string;
}): string {
  if (n.type === "friend_request") return "/friends";
  if ((n.type === "friend_accepted" || n.type === "friend_reminder" || n.type === "follow") && n.actor) {
    return `${profilePath(n.actor.handle)}`;
  }
  if ((n.type === "message" || n.type === "message_reaction" || n.type === "message_mention") && n.conversationId) return `/messages/${n.conversationId}`;
  // 0322: the row's own link first — it is the secret thread for a secret chat — then the chat, then the inbox
  if (n.type === "chat_reminder") return n.href ?? (n.conversationId ? `/messages/${n.conversationId}` : "/messages");
  if (n.postId) return `/p/${n.postId}`;
  if (isContentHref(n.href)) return n.href!;
  /*
    🔴 Owner, 2026-11-27: notifications "just go to the feed page instead of opening the notification in full … so users
    can read clearly and see details of it". A sign-in alert, a download result, a security or payment notice, a system
    message: tapping it opens the notification itself, whole, with an "Open …" button to the page it relates to
    (which is where these used to jump — the admin's alerts, linked to the site root, landed on the feed).
  */
  if (n.id) return notificationDetailHref(n.id);
  return n.href ?? defaultHrefFor(n.type);
}

/** Relative "2m", "3h", "5d" style timestamp. */
export function timeAgo(iso: string): string {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
