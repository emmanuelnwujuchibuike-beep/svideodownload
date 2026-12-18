/**
 * @frenzsave/sdk — the cross-platform client for the Frenzsave backend.
 *
 * One backend, four clients: import this from web, iOS, Android and desktop. The
 * folder is dependency-free and framework-free so it can be published to npm as
 * `@frenzsave/sdk` with no changes (see docs/API.md → "Shipping the SDK").
 *
 *   import { FrenzsaveClient } from "@/lib/sdk";        // web (this app)
 *   import { FrenzsaveClient } from "@frenzsave/sdk";   // native / desktop
 */
export { FrenzsaveClient, FrenzsaveError } from "./client";
export type { FrenzsaveClientOptions, TokenProvider } from "./client";
export { MESSAGE_REACTIONS, POST_AUDIENCES, PROFILE_ACCENT_KEYS, PROFILE_ACCENT_LABELS, PROFILE_MOODS, SUGGESTION_FILTERS, CHAT_THEMES } from "./types";
export { COUNTRIES, countryNameOf } from "./countries";
export type {
  ApiEnvelope,
  BillingPlan,
  ChatAttachment,
  ChatConversation,
  ChatLastKind,
  ChatMember,
  ChatMessage,
  ChatPoll,
  ChatPrefs,
  ChatReactor,
  ChatSearchHit,
  ChatUser,
  InboxResponse,
  OwnProfile,
  AppConfig,
  CommentAuthor,
  CommentsResponse,
  PostComment,
  FriendshipState,
  SuggestionFilter,
  ChatSettings,
  ChatTheme,
  ReportTarget,
  MessageNotifyPrefs,
  FriendsList,
  FriendRequest,
  FriendUser,
  PersonCard,
  PostTile,
  SearchResults,
  AppMediaPreview,
  ProfileEdit,
  ComposeDraft,
  ComposeFields,
  ComposeMedia,
  ComposeMediaKind,
  ComposeUploadPlan,
  MediaUploadPlan,
  PostAudience,
  StoryPublish,
  ProfileAccent,
  ProfileMood,
  ProfileVisibility,
  MemberLocation,
  PrivacySettings,
  NotificationSettings,
  PresenceStatus,
  AccountSession,
  DeletionState,
  ProfileTile,
  ThreadResponse,
  ErrorCode,
  FeedItem,
  FeedPublisher,
  FeedResponse,
  FeedSort,
  MediaKind,
  MeResponse,
  Page,
  ResponseMeta,
} from "./types";
