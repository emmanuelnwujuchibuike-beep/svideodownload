/**
 * Frenzsave SDK — shared wire types.
 *
 * IMPORTANT: this folder is the cross-platform client contract. It must stay
 * dependency-free and framework-free (no React, no Next, no `@/` imports) so the
 * exact same code powers web, iOS, Android and desktop. It can be lifted into a
 * published npm package (`@frenzsave/sdk`) with no changes. See docs/API.md.
 */

import type { CoinCategory, CoinRestriction, CoinSource } from "./payments";

/** Stable error codes — mirrors `ErrorCode` in lib/api/respond.ts. */
export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "validation_failed"
  | "rate_limited"
  | "quota_exceeded"
  | "upgrade_required"
  | "reward_required"
  | "upstream_error"
  | "unavailable"
  | "internal"
  | "network" // client-side: request never reached the server
  | "timeout"; // client-side: request exceeded the timeout

export interface ResponseMeta {
  nextCursor?: string | null;
  requestId?: string;
}

export type ApiEnvelope<T> =
  | { ok: true; data: T; meta?: ResponseMeta }
  | { ok: false; error: { code: string; message: string; details?: unknown } };

export type BillingPlan = "free" | "pro" | "business";
/** A Frenz AI subscription (lib/ai/credits/config.ts AiPlanId). */
export type AiPlan = "ai_pro" | "ai_max";

export interface MeResponse {
  authenticated: boolean;
  userId: string | null;
  handle: string | null;
  profile: { displayName: string | null; avatarUrl: string | null; isVerified: boolean } | null;
  plan: BillingPlan;
  /** The active Frenz AI plan, or null. Optional: older servers omit it. */
  aiPlan?: AiPlan | null;
  isPremium: boolean;
  isBusiness: boolean;
  showAds: boolean;
  limits: { dailyDownloads: number; batch: number; apiDailyLimit: number };
}

export type MediaKind = "video" | "audio" | "image";
export type FeedSort = "for_you" | "following" | "recent";

export interface FeedPublisher {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  plan: BillingPlan;
}

export interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  platform: string;
  mediaKind: MediaKind;
  thumbnailUrl: string | null;
  sourceUrl: string;
  mediaUrl: string | null;
  category: string | null;
  durationSec: number | null;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  savesCount: number;
  downloadsCount: number;
  createdAt: string;
  publisher: FeedPublisher;
  viewerLiked: boolean;
  viewerSaved: boolean;
  isFollowing: boolean;
  isOwner: boolean;
  /** Cloudflare Stream UID (null → play `mediaUrl`). */
  streamUid?: string | null;
  /** Natural pixel size of the media, when known. */
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  /** Album/carousel items, in order (multi-media posts only). */
  mediaItems?: { url: string; kind: "image" | "video"; thumbnailUrl: string | null; width: number | null; height: number | null }[];
  /** Present only on Frenz AI posts. */
  contentType?: "ai_video" | "ai_audio";
  /** The viewer's Wow flavour on this post (one of POST_REACTIONS), when they reacted with one. */
  viewerReactionEmotion?: string | null;
  /** Reposts: whether the viewer reposted it, and how many have. */
  viewerReposted?: boolean;
  repostsCount?: number;
  /** "@x reposted" — people the viewer follows who reposted this, and the first one's caption. */
  repostBadge?: { avatars: (string | null)[]; handles: string[]; count: number; caption?: string | null };
  /** Why a repost is in the feed, in the server's words. */
  repostReason?: { kind: string; text: string; emoji: string; detail: string[] };
  /** One comment shown under the post, with the server's reason for choosing it. */
  commentPreview?: { body: string; authorHandle: string; authorName: string; authorAvatarUrl: string | null; reason: "friend" | "creator" | "verified" | "top" | "newest"; likes: number };
  /** A mature post (non-sexual nudity, suggestive, violent). `covered`: the viewer hasn't turned mature posts on — no
   *  picture, video, link or caption was sent; the app draws the eye cover that leads to Settings → Mature posts. */
  mature?: true;
  covered?: true;
}

/** The Wow flavours a like can carry (app/api/posts/[id]/react; the website's REACTIONS). */
export const POST_REACTIONS = [
  { id: "love", glyph: "❤️", label: "Love" },
  { id: "fire", glyph: "🔥", label: "Fire" },
  { id: "funny", glyph: "😂", label: "Funny" },
  { id: "applause", glyph: "👏", label: "Applause" },
  { id: "surprised", glyph: "😮", label: "Surprised" },
  { id: "celebrate", glyph: "🎉", label: "Celebrate" },
  { id: "insightful", glyph: "💡", label: "Insightful" },
  { id: "support", glyph: "🤝", label: "Support" },
] as const;
export type PostReaction = (typeof POST_REACTIONS)[number]["id"];

export interface FeedResponse {
  items: FeedItem[];
  sort: FeedSort;
}

/** A page plus the cursor to fetch the next one (null when exhausted). */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/* ------------------------------- messaging ------------------------------- */
// Mirrors (a subset of) lib/social/messages.ts — the fields every client renders.

export interface ChatUser {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export type ChatLastKind = "location" | "contact" | "poll" | "image" | "video" | "audio" | "file" | null;

export interface ChatConversation {
  id: string;
  type: "direct" | "group" | "secret";
  title: string | null;
  avatarUrl: string | null;
  other: ChatUser | null;
  memberCount: number;
  lastBody: string | null;
  lastMessageKind: ChatLastKind;
  lastAt: string;
  fromMe: boolean;
  lastStatus: "sent" | "delivered" | "seen" | null;
  unread: boolean;
  unreadCount: number;
  muted: boolean;
  archived: boolean;
  pinned: boolean;
  streakDays: number;
  /** A message request to you: someone you don't follow and aren't friends with, and you never replied. Optional. */
  isRequest?: boolean;
}

export interface InboxResponse {
  conversations: ChatConversation[];
  unread?: number;
  /** The viewer's own "show when I'm typing" setting (full inbox only). Off ⇒ the app neither sends nor shows typing, as on the website. */
  typingIndicatorsEnabled?: boolean;
}

/**
 * The emojis a message can be reacted with. The server accepts exactly these (lib/social/comment-meta's
 * COMMENT_REACTIONS); a copy lives here so the SDK stays self-contained, and lib/sdk/chat.test.ts fails if they drift.
 */
export const MESSAGE_REACTIONS = ["❤️", "👍", "🔥", "😂", "👏", "😮", "😢", "🎉"] as const;

/** PATCH /api/conversations/[id]/me — a chat's settings for the viewer alone. */
/** The chat themes a member can pick (the website's PICKABLE_THEMES; null = the default look). */
export const CHAT_THEMES = ["blue", "purple", "pink", "midnight", "mono"] as const;
export type ChatTheme = (typeof CHAT_THEMES)[number];

/** GET /api/conversations/[id] — a chat's shared settings, for its options sheet. */
export interface ChatSettings {
  id: string;
  type: "direct" | "group" | "secret";
  title: string | null;
  /** A group's own photo (null: the members' faces stand in). */
  avatarUrl?: string | null;
  other: { id: string; handle: string; displayName: string; avatarUrl: string | null; isVerified: boolean } | null;
  viewerRole: "owner" | "admin" | "member" | null;
  onlyAdminsCanSend: boolean;
  disappearAfterSeconds: number | null;
  /** May be a theme the website set that the app can't pick (green, orange): shown, not offered. */
  theme: string | null;
  wallpaperUrl: string | null;
}

/** What a report can be about (website /api/report). */
/** sub_post / sub_comment: Exclusive content (0247), reviewed by an admin every time (lib/sub/moderation.ts). */
export type ReportTarget = "post" | "comment" | "user" | "sub_post" | "sub_comment";

export interface ChatPrefs {
  muted?: boolean;
  archived?: boolean;
  pinned?: boolean;
  hidden?: boolean;
}

/** One hit from GET /api/messages/search, or one starred message (GET /api/messages/starred adds starredAt). */
export interface ChatSearchHit {
  messageId: string;
  conversationId: string;
  conversationType: "direct" | "group";
  /** Group title, or the other person's display name for a direct chat. */
  conversationLabel: string;
  conversationAvatarUrl: string | null;
  senderId: string;
  senderName: string;
  body: string;
  createdAt: string;
  starredAt?: string;
}

/** GET /api/messages/polls/[id] — a poll's live tally. */
export interface ChatPoll {
  id: string;
  question: string;
  options: string[];
  votesByOption: number[];
  totalVotes: number;
  viewerOptionIndex: number | null;
}

/** A group member (GET /api/conversations/[id]/members). */
export interface ChatMember {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  role: "owner" | "admin" | "member";
}

/** Who reacted to a message, and with what. */
export interface ChatReactor {
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  emoji: string;
}

export interface ChatAttachment {
  id: string;
  /** The server stores files as "document" (older clients called it "file"). */
  kind: "image" | "video" | "audio" | "document" | "file";
  url: string;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** A voice note's bars (0–100), as the website draws them. */
  waveform?: number[] | null;
  filename?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
}

/** One file sent with a message (POST /api/messages `attachments[]`); the URL must be one this account uploaded. */
export interface ChatAttachmentInput {
  mediaKind: "image" | "video" | "audio" | "document";
  mediaUrl: string;
  thumbnailUrl?: string;
  mediaWidth?: number;
  mediaHeight?: number;
  durationMs?: number;
  waveform?: number[];
  filename?: string;
  mimeType?: string;
  sizeBytes?: number;
}

/** A shared place or friend (POST /api/messages `metadata`). */
/** One file in a chat's Media / Files tab (lib/social/conversation-media.ts). */
export interface ChatMediaItem {
  id: string;
  messageId: string;
  createdAt: string;
  kind: "image" | "video" | "audio" | "document";
  url: string;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
}
/** One web link written in a chat (never a Secret Chat's). */
export interface ChatLinkItem {
  id: string;
  messageId: string;
  createdAt: string;
  url: string;
  host: string;
}
export type ChatMediaTab = "media" | "links" | "files";
export type ChatMediaPage =
  | { tab: "links"; items: ChatLinkItem[]; nextBefore: string | null }
  | { tab: "media" | "files"; items: ChatMediaItem[]; nextBefore: string | null };

export type ChatShareMeta =
  | { kind: "location"; lat: number; lng: number; label: string | null }
  | { kind: "contact"; friendId: string; displayName: string; handle: string; avatarUrl: string | null };

export interface ChatMessage {
  id: string;
  body: string;
  createdAt: string;
  mine: boolean;
  senderId: string;
  encryptionIv: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  replyTo: { id: string; body: string; senderId: string; deleted: boolean } | null;
  editedAt: string | null;
  deletedAt: string | null;
  pinned: boolean;
  reactions: { emoji: string; count: number; mine: boolean }[];
  attachments: ChatAttachment[];
  metadata: Record<string, unknown> | null;
}

export interface ThreadResponse {
  messages: ChatMessage[];
  syncedAt: string;
}

/* -------------------------------- profile -------------------------------- */

export interface ProfileTile {
  id: string;
  mediaKind: MediaKind;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  albumCount: number;
  likesCount: number;
  /** A mature post. `covered`: the viewer hasn't turned mature posts on — nothing of it was sent; draw the eye cover. */
  mature?: true;
  covered?: true;
}

/** GET /api/v1/app/profile — the signed-in member's own profile (the website's profile hero fields). */
export interface OwnProfile {
  id: string;
  handle: string;
  displayName: string;
  bio: string | null;
  website: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  isVerified: boolean;
  plan: BillingPlan;
  /** Your active Frenz AI plan, or null. Optional: older servers omit it. */
  aiPlan?: AiPlan | null;
  typeLabel: string | null;
  location: string | null;
  joinedAt: string;
  /** Current daily streak, as the website's profile pill shows it; null when streaks are off. Optional: older servers omit it. */
  streak?: number | null;
  /** Your reputation rank, as the website's reputation rail shows it (always yours to see). Optional: older servers. */
  reputation?: ProfileReputation | null;
  /** Your Exclusive tab: setup until it's live, then your settings (lib/sub/app-offer.ts). Optional: older servers. */
  exclusive?: AppExclusive | null;
  /** The editor's current values (optional: older servers omit them). */
  visibility?: ProfileVisibility;
  status?: string | null;
  mood?: string | null;
  accent?: string | null;
  profileType?: string;
  stats: { posts: number; followers: number; following: number; likes: number };
  posts: ProfileTile[];
  saved: ProfileTile[];
}

/** The fields the app's Edit profile sends to PATCH /api/profile (the website editor's own fields, by the same names). */
export interface ProfileEdit {
  display_name?: string | null;
  bio?: string | null;
  website?: string | null;
  handle?: string;
  avatar_url?: string | null;
  banner_url?: string | null;
  visibility?: ProfileVisibility;
  status?: string | null;
  mood?: ProfileMood | null;
  accent?: ProfileAccent | null;
}

export type ProfileVisibility = "public" | "followers" | "private";

/** The moods and accents the server accepts (lib/social/profile-moods); lib/sdk/account.test.ts fails if these drift. */
export const PROFILE_MOODS = ["Inspired", "Focused", "Relaxed", "Excited", "Creative", "Celebrating", "Motivated", "Peaceful"] as const;
export type ProfileMood = (typeof PROFILE_MOODS)[number];
export const PROFILE_ACCENT_KEYS = ["blue", "violet", "emerald", "rose", "amber", "cyan"] as const;
export type ProfileAccent = (typeof PROFILE_ACCENT_KEYS)[number];
/** The website's names for each accent (lib/social/profile-moods PROFILE_ACCENTS; a test keeps them equal). */
export const PROFILE_ACCENT_LABELS: Record<ProfileAccent, string> = {
  blue: "Electric Blue",
  violet: "Royal Purple",
  emerald: "Emerald",
  rose: "Rose",
  amber: "Amber",
  cyan: "Cyan",
};

/** GET/PUT /api/profile/location. */
export interface MemberLocation {
  countryCode: string | null;
  city: string | null;
  visibility: "public" | "friends" | "private";
}

/**
 * GET /api/privacy?all=1 — every privacy setting (the website's Privacy page). PATCH takes any subset.
 * Typed loosely on purpose: a newer server may add a setting the app doesn't know yet, and the app only
 * edits keys it shows.
 */
/** Settings → Stories (website /api/stories/settings). */
export interface StorySettings {
  defaultAudience: "everyone" | "close_friends";
  replies: "everyone" | "following" | "off";
  allowReshare: boolean;
}
/** Someone your stories are hidden from (/api/stories/hidden). */
export interface StoryHiddenPerson {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
}
/** Settings → Discovery (website /api/discovery/settings): the optional fields you can be found by. */
export interface DiscoverySettings {
  discoverable: boolean;
  fields: string[];
  directoryListed: boolean;
}
/** Frenz AI · Text to Video (website /api/ai/video/*): what the member chose. Prices are always the server's. */
export interface AiTextToVideoInput {
  prompt: string;
  options?: { durationSeconds?: number; resolution?: "720p" | "1080p" | "4k"; aspectRatio?: "16:9" | "9:16" | "1:1"; audio?: "native" | "off" };
}
/** Frenz AI · Image to Video: the photo the clip starts on (a link from aiVideoUpload), and optionally what happens. */
export interface AiImageToVideoInput {
  firstFrameUrl: string;
  prompt?: string;
  options?: AiTextToVideoInput["options"];
}
export type AiVideoFeature = "text_to_video" | "image_to_video";
/** A price the server worked out (never computed on the phone). */
export interface AiVideoQuote {
  feature: string;
  resolution: string;
  seconds: number;
  billableSeconds: number;
  totalCents: number;
  credits: number | null;
  pricingVersion: number;
}
export type AiQuoteAnswer =
  | { ok: true; quote: AiVideoQuote; complimentary?: { available?: boolean; eligible?: boolean; rules?: string; blockedBy?: string | null } }
  | { ok: false; reason?: string; capability?: { state: string; reason: string } };
/* ── Frenz AI · Lip Sync (website routes /api/ai/lip-sync/*) ── */
/** A one-file upload target the server signed (PUT the bytes to `uploadUrl`). */
export interface AiUploadTicket {
  path: string;
  uploadUrl: string;
  expiresIn: number;
}
export interface LipSyncVoice {
  id: string;
  label: string;
  blurb: string;
  own?: boolean;
}
export interface LipSyncConfigView {
  config: {
    enabled: boolean;
    textMode: { enabled: boolean; minimumCharacters: number; maximumCharacters: number; speed: { min: number; max: number; default: number } };
    audioMode: { enabled: boolean; maximumDurationSeconds: number; maximumUploadBytes: number };
    video: { maximumDurationSeconds: number; minimumDurationSeconds: number; maximumUploadBytes: number };
    voices: LipSyncVoice[];
    languages: { code: string; label: string }[];
  };
  available: boolean;
  unavailableReason: string | null;
  processingAvailable: boolean;
  processingUnavailableReason: string | null;
}
/** The server's signed price. Sent back unchanged (these fields only) to start the job. */
export interface LipSyncQuoteView {
  id: string;
  durationMs: number;
  speechSource: "text" | "audio";
  speechPath: "native" | "tts" | "audio";
  textCharacters: number;
  routeKey: string;
  totalCents: number;
  currency: string;
  pricingConfigVersion: number;
  expiresAt: string;
  credits?: number | null;
}
export interface LipSyncQuoteAnswer {
  quote: LipSyncQuoteView;
  billing: { complimentary: boolean; remaining: number | null; reason: string | null };
}
export type LipSyncSpeech =
  | { source: "text"; text: string; voiceId?: string | null; languageCode?: string | null; speed?: number }
  | { source: "audio"; audio: { name: string; mimeType: string; size: number; durationMs: number | null } };
export interface LipSyncCreateInput {
  clientRequestId: string;
  video: { name: string; mimeType: string; size: number; durationMs: number; width: number; height: number; hasAudio?: boolean | null };
  speech: LipSyncSpeech;
}
export interface LipSyncCreated {
  job: AiJob;
  created: boolean;
  uploads: { video: AiUploadTicket; audio: AiUploadTicket | null } | null;
}

/* ── Frenz AI · Voice clone (website routes /api/ai/voice-clones/*) ── */
export interface VoiceCloneConfigView {
  config: {
    enabled: boolean;
    priceLine: string | null;
    freeClonesPerMonth: number;
    samples: { minimum: number; maximum: number; maximumBytes: number; minimumSecondsTotal: number; maximumSecondsEach: number; formatLabels: string[] };
  };
  free: { allowance: number; used: number; remaining: number };
  /** The price of the next voice; 0 when it's a free one. Sent back unchanged to start. */
  quote: { totalCents: number; pricingConfigVersion: number; credits?: number };
  slots: { used: number; total: number };
  available: boolean;
  unavailableReason: string | null;
}
export interface VoiceCloneView {
  id: string;
  name: string;
  status: "pending" | "ready" | "failed" | "deleted" | string;
  sampleCount: number;
  createdAt: string;
}
export interface VoiceCloneCreated {
  job: AiJob;
  created: boolean;
  uploads: { index: number; path: string; uploadUrl: string; expiresIn: number }[];
}

/** One turn of a conversation with the Frenz assistant. */
export interface AssistantTurn {
  role: "user" | "assistant";
  content: string;
}
/** A free writing tool's request: a photo's frames (data:image/jpeg;base64,…) or text, never a file upload. */
export interface AiWriteInput {
  tool: "describe" | "caption" | "translate" | "summarise";
  mediaKind: "image" | "video" | "audio";
  text?: string;
  frames?: string[];
}
/** What a writing tool made, and the day's free allowance after it (uses, not money). */
export interface AiWriteResult {
  result: string;
  tool: string;
  credits: { used: number; limit: number };
}
export type AiJobStatus = "queued" | "waiting" | "acquiring" | "processing" | "finalizing" | "completed" | "failed" | "cancelled" | "expired" | "deleted";
/** One AI job as the server shows it (no paths, no provider). */
export interface AiJob {
  id: string;
  feature: string;
  status: AiJobStatus;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  result: { durationSeconds: number | null; hasPoster: boolean } | null;
  error: { code: string; message: string } | null;
}
export type PrivacySettings = Record<string, string | boolean | string[] | Record<string, unknown> | null>;

/** GET /api/notification-settings → `settings` (the website's Notifications page). PATCH takes any subset. */
export interface NotificationSettings {
  masterEnabled: boolean;
  pushEnabled: boolean;
  inAppEnabled: boolean;
  categoryPrefs: Record<string, { enabled: boolean; push: boolean; alwaysDeliver?: boolean }>;
  quietHoursEnabled: boolean;
  quietHoursStartUtc: number;
  quietHoursEndUtc: number;
  quietHoursTz: string | null;
  hidePushPreview: boolean;
  digestEnabled: boolean;
  [key: string]: unknown;
}

/** The message-related switches GET /api/notification-settings returns beside the settings. */
export interface MessageNotifyPrefs {
  /** Email me new messages — turning it off needs push on a device (hasPush). */
  messageEmail: { on: boolean; hasPush: boolean; ready: boolean };
  messageRequest: { push: boolean; email: boolean; ready: boolean };
  giftNotify: { push: boolean; email: boolean; ready: boolean };
}

export type PresenceStatus = "available" | "away" | "busy" | "dnd" | "invisible";

/** One signed-in session (GET /api/v1/app/sessions). */
export interface AccountSession {
  id: string;
  createdAt: string;
  lastActiveAt: string;
  device: { label: string; icon: string };
  isCurrent: boolean;
  isTrusted: boolean;
}

/** GET/POST /api/account/delete. */
export interface DeletionState {
  requestedAt: string | null;
  purgesAt: string | null;
}

/** GET /api/v1/app/config — admin-controlled switches for the native app. */
export interface AppConfig {
  /** Scan & Rewatch may save media from pasted links (admin switch `app-media-saving`, OFF by default). */
  mediaSaving: boolean;
  /**
   * 0359/0365: Pro saves freely; a free member has `freeLimit` saves a MONTH per account and phone (the admin's app
   * number), back at `resetsAt`, each after a reward ad when `rewardAd`. Null when signed out.
   */
  saves?: { pro: boolean; freeLimit: number; freeUsed: number; resetsAt?: string; rewardAd?: boolean } | null;
  /** Multiple links in Scan & Rewatch: the admin's switch and how many links this plan may add. Null signed out. */
  multiLinks?: { enabled: boolean; sourceLimit: number; fetchConcurrency: number; upsellMessage: string } | null;
}

export type RewardAdSource = "admob" | "campaign" | "none";
/** POST /api/v1/app/reward/start (0365). */
export type RewardStartView =
  | { required: false }
  | {
      required: true;
      sessionId: string;
      /** the platform's AdMob rewarded unit, or null (AdMob off) */
      admobUnit: string | null;
      /** a Frenz ad-platform video campaign to play when AdMob has no ad, or null */
      campaign: {
        id: string;
        creativeId: string;
        videoUrl: string;
        posterUrl: string | null;
        headline: string | null;
        advertiser: string;
        destinationUrl: string;
        duration: number | null;
        /** how long it must play before the reward */
        seconds: number;
      } | null;
    };

/** GET /api/v1/app/ai-showcase — one Frenz AI showcase slide the admin edits (lib/ai/showcase/slides.ts). */
export interface AiShowcaseSlide {
  id: string;
  chip: string;
  title: string;
  /** The headline's second line, drawn in the accent colour. */
  highlight: string;
  description: string;
  /** The tool it is about: "text-to-video", "image-to-video", "lip-sync", "text-to-audio", "voice-cloning", … */
  target: string;
  image: { sm: string; lg: string; width: number; height: number } | null;
  /** A short muted loop; the image is its poster. */
  video: { url: string } | null;
  alt: string;
}

/** POST /api/v1/app/media — a pasted link's preview: what it is and which formats can be saved. */
export interface AppMediaPreview {
  title: string;
  platformName: string;
  thumbnail: string | null;
  durationSeconds: number | null;
  creator: string | null;
  /** The poster's @username and profile picture, where the platform gave them. Older servers leave them out. */
  creatorHandle?: string | null;
  creatorAvatar?: string | null;
  formats: {
    formatId: string;
    kind: "video" | "audio" | "image";
    label: string;
    ext: string;
    filesize: number | null;
    /** A distinct item of a link with several (a story's snaps, a carousel's slides). Older servers leave it out. */
    separate?: boolean;
    /** That item's own cover. Older servers leave it out. */
    thumbnail?: string | null;
  }[];
}

/* ── Friends & Explore (website routes /api/search, /api/friends, /api/people/suggestions, /api/explore) ── */

/** The suggestion filters the website's /api/people/suggestions accepts (lib/social/graph/suggestions.ts). */
export const SUGGESTION_FILTERS = ["all", "mutual", "creators", "businesses", "professionals", "verified", "nearby"] as const;
export type SuggestionFilter = (typeof SUGGESTION_FILTERS)[number];

export type FriendshipState = "self" | "friends" | "outgoing" | "incoming" | "none";

/** A person in search results or suggestions. */
export interface PersonCard {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  followersCount: number;
  isFollowing: boolean;
  /** Suggestions only: why they're suggested (never names a private connection). */
  reason?: string;
}

/** A post as the grids draw it (a subset of the website's PostCard). */
export interface PostTile {
  id: string;
  /** "text": a write-up with no media — the grid draws `text` as its cover (lib/sdk/text-cover.ts). */
  mediaKind: "video" | "audio" | "image" | "text";
  /** A write-up's words, for its cover. */
  text?: string;
  /** Some lists (search, Explore) send the post title; a write-up's title is its words. */
  title?: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  albumCount?: number;
  likesCount: number;
  /** A mature post. `covered`: the viewer hasn't turned mature posts on — nothing of it was sent; draw the eye cover. */
  mature?: true;
  covered?: true;
}

export interface SearchResults {
  people: PersonCard[];
  posts: PostTile[];
  /** Hashtags and categories matching the query (Search's Topics). */
  tags?: ExploreTopic[];
}

/** A discovery post as Explore draws it (the website's PostCard; older servers may leave the optional fields out). */
export interface ExplorePost extends PostTile {
  title?: string;
  category?: string | null;
  viewsCount?: number;
  commentsCount?: number;
  createdAt?: string;
  /** Who posted it. */
  publisher?: { id: string; handle: string; displayName: string; avatarUrl: string | null };
}

/** A trending topic: a hashtag people post under, or one of the fixed categories, with its exact public post count. */
export interface ExploreTopic {
  tag: string;
  postCount: number;
  thumbnailUrl: string | null;
  source: "hashtag" | "category";
}

/** What Explore asks /api/explore for. */
export interface ExploreQuery {
  sort?: "trending" | "recent";
  category?: string | null;
  kind?: "video" | "image" | "audio" | null;
  /** "week": only the last 7 days' posts. */
  window?: "week" | null;
  limit?: number;
  /** "new": only people outside your follows and friends (the app's Explore discovery). */
  circle?: "new" | null;
  /** The next window of the ranking (0-based). */
  page?: number;
}

export interface FriendUser {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface FriendRequest {
  id: string;
  note: string | null;
  createdAt: string;
  user: FriendUser;
}

export interface FriendsList {
  friends: { since: string; user: FriendUser }[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

/* ── A post and its comments (website /api/posts/[id]/feed-item and /comments) ── */

export interface CommentAuthor {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

/** What a gift comment shows (lib/gift/comment-gifts.ts CommentGift). */
export interface CommentGiftCard {
  giftId: string;
  name: string;
  imageUrl: string | null;
  animationUrl: string | null;
  rarity: string;
  priceFgc: number;
  quantity: number;
  recipientName: string;
}

/** A comment as the app draws it (a subset of the website's CommentNode; richer kinds show their text only). */
export interface PostComment {
  id: string;
  body: string;
  sticker: string | null;
  /** A sticker gift sent on the post (`gf:<gift id>`, 0304): the gift's own snapshot, never the comment's words. */
  gift?: CommentGiftCard | null;
  imageUrl: string | null;
  /** The clip behind a video sticker (`vs:<uuid>`); null for an emoji sticker. */
  stickerMedia?: { videoUrl: string; posterUrl: string } | null;
  /** A voice comment: its file, length and bars (0–100). */
  voiceUrl?: string | null;
  voiceDurationMs?: number | null;
  voiceWaveform?: number[] | null;
  /** A short video reply. */
  videoUrl?: string | null;
  videoDurationMs?: number | null;
  videoThumbnailUrl?: string | null;
  /** A mood tag id (COMMENT_MOODS). Older servers leave it out. */
  mood?: string | null;
  /** A location comment. */
  location?: { lat: number; lng: number; label: string | null } | null;
  /** Quote reply: a snippet of the quoted comment on the same post. */
  quotedComment?: { id: string; author: CommentAuthor | null; bodySnippet: string } | null;
  likesCount: number;
  viewerLiked: boolean;
  pinned: boolean;
  createdAt: string;
  author: CommentAuthor | null;
  canDelete: boolean;
  replies: PostComment[];
}

export interface CommentsResponse {
  comments: PostComment[];
  /** Whether the signed-in viewer may comment (off, followers-only, blocked and muted say no). */
  canComment: boolean;
  loggedIn: boolean;
}

/* ───────────── Create: posts (app/api/compose/*), reels and stories (POST /api/stories) ───────────── */

/** Who a post reaches (lib/compose/rules AUDIENCES; a test keeps them equal). */
export const POST_AUDIENCES = ["public", "frenz", "close_friends", "subscribers", "only_me"] as const;
export type PostAudience = (typeof POST_AUDIENCES)[number];
export type ComposeMediaKind = "image" | "video" | "gif";

/** The draft's fields the app edits (a subset of lib/compose/rules DraftFields, same names). */
export interface ComposeFields {
  caption?: string;
  audience?: PostAudience;
  aspectRatio?: "1:1" | "4:5" | "9:16" | "16:9";
  scheduledAt?: string | null;
  allowComments?: boolean;
  allowSaving?: boolean;
  allowRemix?: boolean;
  /** Mature (non-sexual nudity, suggestive, violent): covered for anyone who hasn't turned mature posts on. */
  mature?: boolean;
  [key: string]: unknown;
}

export interface ComposeMedia {
  id: string;
  position: number;
  kind: ComposeMediaKind;
  url: string | null;
  thumbnail_url: string | null;
  upload_status: "pending" | "uploading" | "uploaded" | "failed";
  upload_id: string | null;
}

export interface ComposeDraft {
  id: string;
  client_draft_id: string;
  fields: ComposeFields;
  status: "open" | "publishing" | "published" | "discarded";
  post_id: string | null;
  media: ComposeMedia[];
}

/** How to send a post's file: one PUT, or 8 MB pieces for a big video. */
export type ComposeUploadPlan =
  | { mode: "single"; uploadUrl: string; publicUrl: string }
  | { mode: "multipart"; uploadId: string; partBytes: number; parts: number; publicUrl: string };

/** POST /api/uploads/presign — where a reel's or story's file goes (R2 link, or a Supabase key). */
export type MediaUploadPlan = { backend: "r2"; key: string; uploadUrl: string; publicUrl: string } | { backend: "supabase"; key: string };

/** POST /api/stories body: a reel, a story, or a single-file post (the website's Reel and Story composers). */
export interface StoryPublish {
  mediaUrl: string;
  mediaKind: "image" | "video";
  caption?: string;
  thumbnailUrl?: string;
  destination: "post" | "reel" | "story" | "both";
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  audience?: "everyone" | "close_friends";
  /** Mature: covered for anyone who hasn't turned mature posts on; never sent to stories. */
  mature?: boolean;
}

/* ── Stories rings (GET /api/stories; lib/social/stories.ts) ── */

export interface StoryRingItem {
  id: string;
  mediaUrl: string;
  mediaKind: "image" | "video";
  caption: string | null;
  createdAt: string;
  thumbnailUrl: string | null;
  /** this viewer has watched it */
  seen?: boolean;
  expiresAt?: string | null;
  allowReplies?: boolean;
}

/** GET /api/stories/:id/views — the author's own "Seen by". Totals are real counts; null = not counted yet (never a made-up 0). */
export interface StoryViewer {
  id: string;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  viewedAt: string;
  screenshotted: boolean;
  reacted: boolean;
}
export interface StoryViewers {
  screenshotAlerts: boolean;
  totals: { viewers: number; reactions: number | null; reshares: number | null };
  viewers: StoryViewer[];
}

export interface StoryRing {
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  stories: StoryRingItem[];
}

/* ── Frenz Coin wallet and gifts (website /api/coin/*, /api/gift/*). Amounts: FC in US cents, FGC in minor units (1 FGC = 100). ── */

/** GET /api/apple/products (0362): the App Store products the iPhone app may offer now. Never a price: StoreKit shows Apple's. */
export interface AppleProductsView {
  enabled: boolean;
  products: { productId: string; kind: "coin_pack" | "ai_plan" | string; coinCents: number | null; plan: string | null }[];
}

/** POST /api/apple/transactions, one answer per signed transaction. `finish`: the app may close it in StoreKit. */
export interface AppleTxResult {
  ok: boolean;
  finish: boolean;
  kind?: string;
  status?: "granted" | "revoked" | "expired";
  already?: boolean;
  coinCents?: number;
  reason?: string;
  error?: string;
}

/** GET /api/coin/wallet, the part the app shows (no money movement in the app beyond gifts and conversion). */
export interface CoinWallet {
  enabled: boolean;
  centsPerCoin: number;
  walletNumber: string | null;
  hideBalance: boolean;
  availableCents: number;
  pendingCents: number;
  heldCents: number;
  totalCents: number;
  nextReleaseAt: string | null;
  /** Adding Frenz Coins through the Bachs checkout: whether it's on, and the allowed amount in US cents. */
  deposits: CoinDepositRules;
}

export interface CoinDepositRules {
  enabled: boolean;
  holdHours: number;
  minCents: number;
  maxCents: number;
}

/** A started deposit: open `url` (the Bachs hosted checkout), then verify `reference`. */
export interface CoinDepositStart {
  url: string;
  reference: string;
  amountCents: number;
  holdHours: number;
  reused: boolean;
}

/** What Bachs said about a deposit. on_hold = paid, credited, waiting out the hold. */
export interface CoinDepositCheck {
  status: "on_hold" | "pending" | "failed" | "review";
  amountCents?: number;
  releaseAt?: string;
}

export type CoinEntryKind = "deposit" | "transfer_in" | "transfer_out" | "transfer_fee" | "withdrawal" | "withdrawal_reversal" | "reversal" | "refund" | "adjustment" | "conversion_in" | "conversion_out" | "conversion_fee" | "purchase";
export type CoinEntryStatus = "pending" | "completed" | "processing" | "held" | "reversed" | "returned";

export interface CoinEntry {
  id: string;
  kind: CoinEntryKind;
  title: string;
  /** signed US cents: + in, − out */
  amountCents: number;
  status: CoinEntryStatus;
  at: string;
  releaseAt: string | null;
  transferId: string | null;
  counterparty: { handle: string | null; name: string | null } | null;
  /** Financial Ecosystem 2.0 (optional: older servers leave them out) */
  category?: CoinCategory | null;
  funding?: CoinSource | null;
  /** coins bought on iPhone or promotional coins: never withdrawable */
  restricted?: CoinRestriction | null;
  reference?: string | null;
}

export interface GiftSticker {
  id: string;
  revision: number;
  name: string;
  description: string | null;
  rarity: "common" | "rare" | "epic" | "legendary";
  category: string | null;
  featured: boolean;
  priceFgc: number;
  imageUrl: string | null;
  animationUrl: string | null;
}

export interface GiftCoinWallet {
  available: number;
  pending: number;
  nextReleaseAt: string | null;
}

export interface GiftGallery {
  stickers: GiftSticker[];
  wallet: GiftCoinWallet;
  giftingReady: boolean;
}

export type GiftBox = "received" | "sent";

export interface GiftHistoryItem {
  id: string;
  at: string;
  conversationId: string;
  sticker: { name: string; imageUrl: string | null; rarity: string };
  /** received = the share earned, sent = the price paid (FGC minor units) */
  amountFgc: number;
  status: "pending" | "released" | "reversed";
  holdUntil: string | null;
  other: { name: string; handle: string | null } | null;
  note: string | null;
  batch: { index: number; size: number };
}

export interface GiftSendInput {
  /** The chat the gift goes into — or, with `place`, none: a gift on a post lands in its comments (0304). */
  conversationId?: string;
  place?: { kind: "post" | "sub_post"; id: string };
  /** required in a group; in a direct chat null (the other member) */
  recipientId: string | null;
  stickerId: string;
  /** the revision and unit price the member was SHOWN: a changed sticker is refused, never silently repriced */
  expectedRevision: number;
  expectedPriceFgc: number;
  quantity: number;
  note: string | null;
  idempotencyKey: string;
}

export interface GiftSendResult {
  ok: true;
  batchId: string;
  giftIds: string[];
  quantity: number;
  duplicate: boolean;
  priceFgc: number;
  totalFgc: number;
  recipientId: string;
  messageId: string | null;
  balanceAfter: number | null;
  holdUntil: string;
}

export type ConversionDirection = "fc_to_fgc" | "fgc_to_fc";

export interface ConversionLeg {
  rateNum: number;
  rateDen: number;
  feeBp: number;
  feeFlat: number;
  minIn: number;
  maxIn: number;
  dailyMaxIn: number;
}

export interface ConversionRules {
  version: number;
  fcToFgc: ConversionLeg;
  fgcToFc: ConversionLeg;
}

export type ConversionPreview =
  | { ok: true; direction: ConversionDirection; input: number; gross: number; fee: number; net: number; remainder: number; version: number }
  | { ok: false; reason: "amount_out_of_range" | "below_fee"; min: number; max: number };

export interface ConversionResult {
  ok: true;
  conversionId: string;
  direction: ConversionDirection;
  input: number;
  gross: number;
  fee: number;
  net: number;
  version: number;
  duplicate: boolean;
}

/** One wallpaper in the app (GET /api/v1/app/wallpapers). `downloads` is a real count. */
export interface AppWallpaper {
  id: string;
  name: string;
  category: string;
  thumbUrl: string;
  imageUrl: string;
  width: number | null;
  height: number | null;
  /** "@handle" for a member's share, else the category. */
  credit: string;
  downloads: number;
  /** Pro-only download (never sent to the iPhone app). */
  proOnly: boolean;
}

export interface AppWallpapers {
  wallpapers: AppWallpaper[];
  categories: string[];
  /** Free saves a day on your plan; 0 = no cap. */
  dailyLimit: number;
}

/** Reputation (lib/social/reputation.ts): a score from real signals and its rank; the rank's two colours are data. */
export interface ProfileReputation {
  score: number;
  rank: { key: string; name: string; from: string; to: string };
  /** Only on your own profile. */
  nextRank?: { key: string; name: string } | null;
  toNext?: number;
}

/** GET /api/v1/app/people/[handle] — another member's profile, by the website's privacy rules. */
export interface PersonProfile {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  isVerified: boolean;
  /** Their site plan, for the seal beside the name. Optional: older servers omit it. */
  plan?: BillingPlan;
  /** null when the account is private to you (or you blocked it) */
  bio: string | null;
  website: string | null;
  followersCount: number;
  followingCount: number;
  postsCount: number | null;
  restricted: boolean;
  viewerHasBlocked: boolean;
  isOwner: boolean;
  isFollowing: boolean;
  friendship: FriendshipState;
  posts: ProfileTile[];
  /** Likes on their posts, as the website's hero shows; null when hidden or unreadable. Optional: older servers. */
  likesCount?: number | null;
  /** They follow you back ("Follows you"). */
  followsYou?: boolean;
  mutualFriends?: number;
  joinedAt?: string | null;
  /** The website's visitor hero lines; null when unset or the profile is private to you. Optional: older servers. */
  typeLabel?: string | null;
  headline?: string | null;
  mood?: string | null;
  status?: string | null;
  /** Their city and country, only when their location setting lets you see it. */
  location?: string | null;
  /** Their reputation rank (the website's pill); null when they hide it or the profile is private to you. */
  reputation?: ProfileReputation | null;
  /** Their Exclusive card; null when they offer none. Never a price in the iPhone app. */
  exclusive?: AppExclusive | null;
}

/* ── Exclusive on profiles (lib/sub/app-offer.ts, /api/sub/posts, /api/members, /api/sub/wallet-pay) ── */

export interface AppExclusiveOption {
  months: number;
  totalCents: number;
  regularTotalCents: number;
  savingsPercent: number;
  promotion: { id: string; name: string; endsAt: string } | null;
}

export interface ExclusiveOwnerSettings {
  priceCents: number | null;
  active: boolean;
  setupStep: number;
  setupCompleted: boolean;
  bundlePrices?: { 3?: number | null; 6?: number | null; 12?: number | null };
  pricingMode?: "price" | "inquiry";
  inquiryMessage?: string | null;
}

export interface AppExclusive {
  /** price "as inquiry": Inquire opens a chat with the creator's auto message */
  inquiry: boolean;
  /** this app may sell it (never the iPhone app) and a price is on offer */
  sellable: boolean;
  quote: { priceCents: number; feeCents: number; totalCents: number; feePercent: number; periodDays: number; options: AppExclusiveOption[] } | null;
  /** only on your own profile */
  owner: { settings: ExclusiveOwnerSettings; bounds: { minPriceCents: number; maxPriceCents: number; purchaseFeePercent: number; withdrawalFeePercent: number } } | null;
}

export type SubMembership = { state: "active"; until: string | null } | { state: "expired"; endedAt: string | null } | { state: "none" };

/** One tile of a creator's Exclusive gallery: covers and counts for a viewer without access, nothing private. */
export interface SubGalleryCard {
  id: string;
  thumbUrl?: string | null;
  caption: string | null;
  removed?: true;
  mature?: true;
  ageLocked?: true;
  matureOff?: true;
  blurUrl?: string;
  blurVideoUrl?: string;
  blurLevel?: string;
  coverUrl: string | null;
  items: number;
  hasVideo: boolean;
  createdAt: string;
}

export interface SubGalleryPage {
  posts: SubGalleryCard[];
  access: boolean;
  isCreator: boolean;
  next: string | null;
  ready: boolean;
  accessUntil?: string | null;
  membership?: SubMembership;
  /** photos and videos behind the lock, for a visitor without access */
  totals?: { images: number; videos: number };
}

export interface SubWalletPayResult {
  ok: true;
  periodEnd: string | null;
  balanceCents: number;
  totalCents: number;
  autoRenew: boolean;
}

export interface SubEarningsView {
  earnings: { pendingCents: number; availableCents: number; heldCents: number; debtCents: number; lifetimeCents: number; withdrawnCents: number; activeSubscribers: number; ledger: { kind: string; amountCents: number; note: string | null; at: string }[]; ready: boolean };
  rules: { withdrawalsEnabled: boolean; withdrawalFeePercent: number; minWithdrawalCents: number };
}

export interface SubEarningsOverview {
  period: { days: number; earnedCents: number; netCents: number; newSubs: number; renewals: number; refunds: number; postsPublished?: number; likes?: number; comments?: number; daily: { day: string; netCents: number; newSubs: number; renewals: number }[] } | null;
  profileVisits: number | null;
  analyticsReady: boolean;
  [key: string]: unknown;
}

/* ── Digital code store (0351): gift cards and codes paid from the Frenz Coin wallet ── */

export interface StoreProduct {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  /** the country the code redeems in; null when the supplier names none */
  redemptionCountry: string | null;
  instructions: string | null;
  /** the wallet price, US cents */
  priceCents: number;
  imageUrl: string | null;
}

export type StoreOrderStage = "confirming_payment" | "processing" | "securing_code" | "delivered" | "returned" | "needs_attention";

export interface StoreOrder {
  id: string;
  reference: string;
  productName: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  priceCents: number;
  status: string;
  stage: StoreOrderStage;
  createdAt: string;
  deliveredAt: string | null;
  failureReason: string | null;
  /** 0358: "topup" (airtime, data, a bill: delivered to `recipient`, nothing to reveal) or "code" */
  kind?: "code" | "topup";
  service?: TopupService | null;
  recipient?: string | null;
  operatorName?: string | null;
}

/* Airtime, data and bills (0358, app/api/topups/*): real-world goods paid from the wallet. Plans are read live from
   DT One and priced on the server; the purchase re-reads and re-prices the plan before any coin is taken. */
export type TopupService = "airtime" | "data" | "bill";

export interface TopupOperator {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-3 */
  countryIso3: string | null;
  countryName: string | null;
  /** the supplier's best match for the number */
  identified: boolean;
}

export interface TopupLookup {
  /** the number in E.164, as the server normalised it */
  mobileNumber: string;
  operators: TopupOperator[];
}

export interface TopupPlan {
  id: string;
  name: string;
  service: TopupService;
  category: string;
  operatorId: string;
  operatorName: string;
  countryIso3: string | null;
  faceMinor: number | null;
  faceCurrency: string | null;
  validity: string | null;
  description: string | null;
  /** what the member must enter: a phone number (E.164) or an account / meter / smartcard number */
  recipient: "mobile_number" | "account_number";
  priceCents: number;
  /** the same price in naira (kobo), at the rate a naira deposit buys coins at; null when there's no rate */
  priceKobo?: number | null;
}

export interface TopupBuyInput {
  planId: string;
  recipient: string;
  /** the price the member was shown: the server refuses if the fresh price differs */
  expectedCents: number;
  /** one per tap of Pay */
  idempotencyKey: string;
}

export interface StoreBuyInput {
  productId: string;
  /** the price the member was shown: the server refuses if its own price differs */
  expectedCents: number;
  /** the redemption country the member confirmed (null when the product names none) */
  country: string | null;
  /** one per tap of Buy */
  idempotencyKey: string;
}

export interface StoreCode {
  code: string;
  pin: string | null;
  serial: string | null;
}

/* Ad campaigns (the website's advertiser routes, app/api/ads/*). The server re-checks every choice against the live
   catalog, locks the price with the database's own quote, and takes the wallet's coins only for that quote. */

/** POST /api/ads/advertiser/draft — format, placement and length, re-checked on the server. */
export interface AdDraftInput {
  campaignId: string | null;
  formatCode: string;
  placementCodes: string[];
  durationId: string;
  name: string;
  businessName: string;
}

/** A signed PUT target for the creative in the private staging bucket. */
export interface AdUploadTicket {
  creativeId: string;
  uploadUrl: string;
  posterUploadUrl: string | null;
  slideUploadUrls: string[];
  audioUploadUrl: string | null;
}

/** The server's verdict on the uploaded bytes (never the phone's own numbers). */
export interface AdUploadResult {
  ok: boolean;
  errors: string[];
  messages: string[];
  mediaUrl: string | null;
  thumbnailUrl: string | null;
  checking?: boolean;
  processing?: boolean;
}

/** POST /api/ads/advertiser/submit — the rules, the words and the link. */
export interface AdSubmitInput {
  campaignId: string;
  name: string;
  businessName: string;
  headline: string;
  description: string;
  destinationUrl: string;
  rulesAccepted: boolean;
  rulesVersion: string;
  referralCode: string | null;
  deviceId: string | null;
  fingerprint: string | null;
}

/** The locked price: the only amount the payment accepts. `total` is what is charged after any free credit. */
/** 0363: the Promote screen for one of your posts (GET /api/ads/promote). */
export interface PromoteMenu {
  post: { id: string; kind: "video" | "image"; thumbnailUrl: string | null; caption: string; durationSec: number | null };
  /** null = it can be promoted; else the reason, in plain words */
  problem: string | null;
  menu: {
    enabled: boolean;
    currency: string;
    periods: { duration_id: string; name: string; days: number; currency: string; price_minor: number }[];
    views: { rate_per_1000_minor: number; min: number; max: number; step: number; periods: { duration_id: string; name: string; days: number }[] } | null;
  };
  /** where it would show; playSeconds = how much of the video plays there (null = the whole post, or a photo) */
  placements: { code: string; name: string; playSeconds: number | null }[];
}
export interface PromoteInput {
  postId: string;
  pricingModel: "fixed_period" | "views_based";
  durationId: string;
  targetViews?: number | null;
  /** the website's target_locations shape (country / state / city); absent = everywhere */
  targetLocations?: unknown;
}

export interface AdQuote {
  quoteId: string;
  expiresAt: string;
  currency: string;
  total: number;
  trialCreditMinor?: number;
}

/** What starting the payment answered. */
export type AdPaymentStart = { free: true; campaignId: string } | { reference: string; url?: string; verifying?: boolean };

/** GET /api/ads/payment/[reference] — the member's own payment. */
export interface AdPaymentView {
  reference: string;
  provider: string;
  state: "verifying" | "paid" | "activating" | "live" | "failed" | "cancelled" | "expired" | "review" | "refunded" | "chargeback";
  amountUsdCents: number;
  campaigns: { id: string; name: string; status: string; startAt: string | null; endAt: string | null; durationDays: number | null; extraDays: number; placement: string | null; format: string | null }[];
}

/** Adding Frenz Coins by bank transfer to the Frenz Bachs virtual account (0357). */
export interface BankTransferInfo {
  available: boolean;
  account: { accountNumber: string; accountName: string; bankName: string } | null;
  walletNumber: string | null;
  /** kobo per US dollar */
  koboPerUsd: number | null;
  holdHours: number;
  recent: { id: string; paidMinor: number; currency: string; amountCents: number | null; status: "unmatched" | "credited" | "rejected"; receivedAt: string }[];
}

/* ── Exclusive (website /api/age, /api/sub/*; lib/sub/feed.ts, lib/sub/posts.ts). Exclusive is specially made content
   people pay for (AI movies, series, lessons …). "Mature" means suggestive, violent or strong language — never sexually
   explicit, which Frenz never allows. ── */

/** GET /api/age — the 18+ check: adult, minor (and the day they may answer again) or not answered yet. */
export interface AgeState {
  status: "adult" | "minor" | "none";
  eligibleOn: string | null;
}

/** A creator as the Exclusive feed names them. */
export interface ExclusiveCreator {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string | null;
  verified: boolean;
  /** when the viewer's paid access ends */
  accessUntil?: string | null;
  /** the viewer's own account */
  self?: true;
  /** the profile's own cover, if they set one */
  coverUrl?: string | null;
  /** a stored, real follower count */
  followers?: number;
  /** likes over their published posts — absent when it could not be read, never guessed */
  likes?: number;
}

/** A creator offered in discover, with the server's own price (the one checkout charges). */
export interface ExclusiveDiscoverCreator extends ExclusiveCreator {
  priceCents: number;
  feeCents: number;
  feePercent: number;
  totalCents: number;
  periodDays: number;
  totalPosts?: number | null;
  /** price on inquiry: the prices are 0 and the member asks in a chat */
  inquiry?: boolean;
}

/** A post of a creator the viewer subscribes to (or their own). */
export interface ExclusivePost {
  id: string;
  creatorId: string;
  createdAt: string;
  caption: string | null;
  items: number;
  hasVideo: boolean;
  previewUrl: string | null;
  hidden: boolean;
  mediaKind?: "image" | "video";
  mediaUrl?: string | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  viewerLiked?: boolean;
  mature?: true;
  /** Mature and the viewer hasn't confirmed they're 18+: no preview or caption was sent */
  ageLocked?: true;
}

/** A locked post of a creator the viewer doesn't subscribe to: a teaser, never the file. */
export interface ExclusiveDiscoverCard {
  id: string;
  creatorId: string;
  createdAt: string;
  coverUrl: string | null;
  items: number;
  hasVideo: boolean;
  mature?: true;
  /** a tiny blurred image (a data URL) */
  blurUrl?: string;
  /** a locked video's tiny blurred clip (24–48 px wide): nothing in it to un-blur */
  blurVideoUrl?: string;
  /** one blurred slide per item (an album slides sideways) */
  slides?: { kind: "image" | "video"; blurUrl?: string; blurVideoUrl?: string }[];
  /** how blurry the creator wants it: "light" | "medium" | "strong" or a slider position "b0"…"b100" */
  blurLevel?: string;
}

/** GET /api/sub/feed */
export interface ExclusiveFeedPage {
  posts: ExclusivePost[];
  creators: Record<string, ExclusiveCreator>;
  next: string | null;
  subscriptions: number;
  discover?: { cards: ExclusiveDiscoverCard[]; creators: Record<string, ExclusiveDiscoverCreator> };
  ready: boolean;
  issuedAt: number;
  previewTtl: number;
  mediaTtl?: number;
  seed?: string;
}

/** GET /api/sub/posts/[id] — the post's files, for a viewer with access. Links expire at `expiresAt`. */
export interface ExclusivePostOpen {
  caption: string | null;
  media: { kind: "image" | "video"; url: string; width: number | null; height: number | null }[];
  expiresAt: string;
  watermark: string | null;
  creatorHandle: string | null;
  mature?: boolean;
}

/* ───────────── Exclusive posting (POST /api/sub/posts, /upload, /upload/multipart) ───────────── */

/** One file of a new Exclusive post: a key in the creator's own private folder (and a video's JPG still). */
export interface ExclusiveMediaInput {
  key: string;
  kind: "image" | "video";
  width?: number | null;
  height?: number | null;
  thumbKey?: string;
}

export interface ExclusivePostInput {
  caption?: string | null;
  media: ExclusiveMediaInput[];
  /** locked: non-subscribers see a blurred preview; hidden: only subscribers know it exists */
  audience?: "locked" | "hidden";
  /** Mature (18+, never sexual or explicit) */
  mature?: boolean;
  blurLevel?: "light" | "medium" | "strong";
}

export type ExclusiveMultipartStep =
  | { action: "start"; ext: string; size: number; contentType?: string }
  | { action: "complete"; key: string; uploadId: string; parts: number }
  | { action: "abort"; key: string; uploadId: string };

/* ───────────── Comment extras (POST /api/posts/:id/comments) and stickers (/api/stickers) ───────────── */

/** What a comment carries besides its words: a sticker, a picture or a voice note (any one, or words alone). */
export interface CommentExtras {
  sticker?: string | null;
  imageUrl?: string | null;
  voiceUrl?: string | null;
  voiceDurationMs?: number | null;
  voiceWaveform?: number[] | null;
  /** A mood tag (COMMENT_MOODS id). */
  mood?: string | null;
  /** Quote reply: any comment on the same post. */
  quotedCommentId?: string | null;
  /** A location comment. */
  locationLat?: number | null;
  locationLng?: number | null;
  locationLabel?: string | null;
}

/** Comment mood tags (lib/social/comment-meta.ts COMMENT_MOODS; a test keeps them equal). */
export const COMMENT_MOODS = [
  { id: "question", label: "Question", emoji: "❓" },
  { id: "opinion", label: "Opinion", emoji: "💭" },
  { id: "tip", label: "Tip", emoji: "💡" },
  { id: "news", label: "News", emoji: "📰" },
  { id: "tutorial", label: "Tutorial", emoji: "🛠️" },
  { id: "funny", label: "Funny", emoji: "😂" },
  { id: "feedback", label: "Feedback", emoji: "📝" },
  { id: "announcement", label: "Announcement", emoji: "📣" },
] as const;

/** GET /api/posts/[id]/poll — a post's poll (lib/social/polls.ts PollView). */
export interface PostPoll {
  id: string;
  postId: string;
  question: string;
  allowMultiple: boolean;
  closesAt: string | null;
  closed: boolean;
  totalVotes: number;
  options: { id: string; label: string; votesCount: number; publicVoters: { handle: string; displayName: string; avatarUrl: string | null }[] }[];
  isOwner: boolean;
  viewerVote: { optionId: string; isPublic: boolean } | null;
}

/** POST /api/comments/assist — what the writing assist does to a draft. */
export type CommentAssistMode = "polish" | "translate" | "summarize";

export interface VideoStickerClip {
  id: string;
  videoUrl: string;
  posterUrl: string;
}

/** GET /api/stickers: the ids I saved (emoji and `vs:` video stickers) and the clips behind the video ones. */
export interface MyStickers {
  saved: string[];
  video: VideoStickerClip[];
}

export interface VideoStickerInput {
  videoUrl: string;
  posterUrl: string;
  durationMs: number;
  width: number;
  height: number;
  mime: "video/mp4" | "video/webm";
}

/* ── Your profile hub in the app (GET /api/v1/app/profile/hub/[key]) — the website's Insights and Only-you lists. ── */

export type ProfileHubKey = "reputation" | "achievements" | "health" | "analytics" | "journey" | "capsules" | "journal" | "friends" | "activity";

export interface ReputationRankStep {
  key: string;
  name: string;
  /** The score this rank starts at. */
  min: number;
  from: string;
  to: string;
}

export interface HubReputation {
  key: "reputation";
  reputation: { score: number; trustIndex: number; progress: number; toNext: number; rank: ReputationRankStep; nextRank: ReputationRankStep | null };
  /** All ten ranks, lowest first. */
  ranks: ReputationRankStep[];
  /** How to rank up, in the formula's own numbers; `max` is the most a way can give (null = no cap). */
  ways: { key: string; title: string; detail: string; max: number | null }[];
}

export interface HubAchievement {
  id: string;
  title: string;
  description: string;
  category: string;
  rarity: string;
  iconKey: string;
  target: number;
  earned: boolean;
  /** 0–1 */
  progress: number;
  value: number;
}

export interface HubHealth {
  key: "health";
  health: {
    score: number;
    band: "critical" | "needs-work" | "good" | "strong" | "excellent";
    pillars: { key: string; label: string; score: number; weight: number; blurb: string }[];
    recommendations: { id: string; pillar: string; title: string; detail: string; href: string }[];
    strengths: string[];
  } | null;
}

export interface TimeCapsuleItem {
  id: string;
  title: string;
  /** null while locked — the server never sends a sealed message early. */
  message: string | null;
  unlockAt: string;
  createdAt: string;
  locked: boolean;
}

export type HubSection =
  | HubReputation
  | { key: "achievements"; achievements: HubAchievement[] }
  | HubHealth
  | { key: "analytics"; data: { views: number; likes: number; comments: number; shares: number; saves: number }; topContent: { id: string; title: string | null; thumbnailUrl: string | null; views: number; likes: number } | null }
  | { key: "journey"; entries: { key: string; iconKey: string; tint: string; title: string; sub?: string; date?: string; thumbnailUrl?: string | null }[] }
  | { key: "capsules"; capsules: TimeCapsuleItem[] }
  | { key: "journal"; entries: { id: string; content: string; mood: string | null; createdAt: string }[] }
  | { key: "friends"; friends: { name: string; handle: string; avatarUrl: string | null }[] }
  | { key: "activity"; rows: { id: string; kind: string; text: string; time: string }[] };
