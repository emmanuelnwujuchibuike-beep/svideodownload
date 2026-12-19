/**
 * Frenzsave SDK — the client every platform shares.
 *
 * Zero dependencies, framework-free, built on the global `fetch` available in
 * browsers, Node 18+, React Native (Expo), Electron and Tauri. The same instance
 * pattern powers web, iOS, Android and desktop:
 *
 *   const api = new FrenzsaveClient({
 *     baseUrl: "https://frenzsave.com",
 *     getToken: () => supabase.auth.getSession().then(s => s.data.session?.access_token ?? null),
 *     client: "ios",
 *   });
 *   const me = await api.me();
 *   const page = await api.feed({ sort: "for_you" });
 *
 * It injects the Supabase access token, unwraps the response envelope, throws a
 * typed FrenzsaveError, retries transient failures with backoff, dedupes
 * identical in-flight GETs, and supports timeouts/cancellation.
 */
import type { ApiEnvelope, FeedItem, PostReaction, CommentsResponse, FriendshipState, FriendsList, PersonCard, ExplorePost, ExploreQuery, ExploreTopic, SuggestionFilter, ChatSettings, ChatTheme, ChatAttachmentInput, ChatShareMeta, ChatMediaTab, ChatMediaPage, StorySettings, StoryHiddenPerson, DiscoverySettings, AiTextToVideoInput, AiImageToVideoInput, AiVideoFeature, AiQuoteAnswer, LipSyncConfigView, LipSyncQuoteAnswer, LipSyncQuoteView, LipSyncCreateInput, LipSyncCreated, VoiceCloneConfigView, VoiceCloneView, VoiceCloneCreated, AiJob, ReportTarget, MessageNotifyPrefs, PersonProfile, CoinWallet, CoinDepositStart, CoinDepositCheck, StoreProduct, StoreOrder, StoreBuyInput, StoreCode, TopupLookup, TopupPlan, TopupBuyInput, BankTransferInfo, AdDraftInput, AdUploadTicket, AdUploadResult, AdSubmitInput, AdQuote, PromoteMenu, PromoteInput, AdPaymentStart, AdPaymentView, CoinEntry, GiftGallery, GiftBox, GiftHistoryItem, GiftSendInput, GiftSendResult, ConversionRules, ConversionDirection, ConversionResult, SearchResults, AppConfig, AiShowcaseSlide, AppMediaPreview, FeedResponse, FeedSort, InboxResponse, AccountSession, DeletionState, MemberLocation, NotificationSettings, PresenceStatus, PrivacySettings, ChatMember, ChatPoll, ChatPrefs, ChatReactor, ChatSearchHit, MeResponse, OwnProfile, Page, ProfileEdit, ThreadResponse, ComposeDraft, ComposeFields, ComposeMedia, ComposeMediaKind, ComposeUploadPlan, MediaUploadPlan, StoryPublish, StoryRing, StoryViewers, AgeState, ExclusiveFeedPage, ExclusivePostOpen, ExclusiveOwnerSettings, SubGalleryPage, SubWalletPayResult, SubEarningsView, SubEarningsOverview, ExclusivePostInput, ExclusiveMultipartStep, CommentExtras, MyStickers, VideoStickerClip, VideoStickerInput, AppWallpapers, AssistantTurn, AiWriteInput, AiWriteResult, HubSection, ProfileHubKey } from "./types";

export type TokenProvider = () => string | null | undefined | Promise<string | null | undefined>;

export interface FrenzsaveClientOptions {
  /** API origin, e.g. "https://frenzsave.com" (no trailing slash needed). */
  baseUrl: string;
  /** Returns the current Supabase access token, or null when signed out. */
  getToken?: TokenProvider;
  /** Override fetch (tests, custom agents). Defaults to global fetch. */
  fetch?: typeof fetch;
  /** Per-request timeout in ms. Default 15000. */
  timeoutMs?: number;
  /** Max automatic retries for transient failures. Default 2. */
  maxRetries?: number;
  /** Client tag sent as X-Client (e.g. "web", "ios", "android", "desktop"). */
  client?: string;
  /**
   * 0359: the native app's random install id (kept in the Keychain), sent as X-Frenz-Device so free saves are
   * counted per phone as well as per account. The server stores only a keyed hash of it. Not set on the website.
   */
  getDeviceId?: () => Promise<string | null>;
}

export class FrenzsaveError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly requestId?: string;
  constructor(code: string, message: string, status: number, details?: unknown, requestId?: string) {
    super(message);
    this.name = "FrenzsaveError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Record<string, string | number | boolean | null | undefined>;
  body?: unknown;
  signal?: AbortSignal;
  /** Skip in-flight dedup (default: dedupe GETs only). */
  noDedupe?: boolean;
  /** This request's own timeout, for slow work such as reading a pasted link (default: the client's). */
  timeoutMs?: number;
}

const RETRYABLE = new Set(["network", "timeout", "upstream_error", "unavailable", "rate_limited"]);
/** Plain action reads: retried on a dropped connection or a 5xx, three times, waiting a little longer each time. */
const ACTION_RETRYABLE = new Set(["network", "timeout", "upstream_error"]);
const ACTION_READ_RETRIES = 3;
const ACTION_BACKOFF_MS = [400, 1200, 2500];

export class FrenzsaveClient {
  private readonly baseUrl: string;
  private readonly getToken?: TokenProvider;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly client?: string;
  private readonly getDeviceIdImpl?: () => Promise<string | null>;
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(opts: FrenzsaveClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.getToken = opts.getToken;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.client = opts.client;
    this.getDeviceIdImpl = opts.getDeviceId;
  }

  /** The app's install id (0359), or null — for downloads that send their own headers. */
  async deviceId(): Promise<string | null> {
    return this.getDeviceIdImpl ? await this.getDeviceIdImpl().catch(() => null) : null;
  }

  /* --------------------------- typed endpoints --------------------------- */

  /** Current identity + entitlements. Never throws on anonymous; returns authenticated:false. */
  me(signal?: AbortSignal): Promise<MeResponse> {
    return this.request<MeResponse>("/api/v1/app/me", { signal });
  }

  /** The admin-controlled switches the app reads at start (today: whether Scan & Rewatch saves from links). */
  appConfig(signal?: AbortSignal): Promise<AppConfig> {
    return this.request<AppConfig>("/api/v1/app/config", { signal, noDedupe: true });
  }
  /** The Frenz AI showcase slides the admin edits — the hero card on the app's AI tool pages. */
  aiShowcase(signal?: AbortSignal): Promise<{ slides: AiShowcaseSlide[] }> {
    return this.request<{ slides: AiShowcaseSlide[] }>("/api/v1/app/ai-showcase", { signal });
  }

  /** Preview a pasted link for saving (403 with the app's sentence while the admin switch is OFF). */
  mediaPreview(url: string, signal?: AbortSignal): Promise<AppMediaPreview> {
    return this.request<AppMediaPreview>("/api/v1/app/media", { method: "POST", body: { url }, signal, timeoutMs: 60_000 });
  }

  /** The address of a saved file (GET, Bearer) — for the app's file download, which sends its own headers. */
  mediaFileUrl(params: { url: string; formatId: string; kind: string; saveId: string }): string {
    return this.buildUrl("/api/v1/app/media/file", { url: params.url, formatId: params.formatId, kind: params.kind, t: params.saveId });
  }

  /** The wallpaper library (GET /api/v1/app/wallpapers): the website's list and your free daily allowance. */
  wallpapers(signal?: AbortSignal): Promise<AppWallpapers> {
    // The whole library in one reply (hundreds of KB): a phone on a slow network needs longer than the default 15s.
    return this.request<AppWallpapers>(`/api/v1/app/wallpapers`, { signal, timeoutMs: 45_000 });
  }

  /** Where a wallpaper is saved from (GET /api/wallpaper?dl=1, counted against the allowance); `t` makes a retry free. */
  wallpaperFileUrl(id: string, saveId: string): string {
    return this.buildUrl("/api/wallpaper", { id, dl: "1", t: saveId });
  }

  /** The client tag this SDK sends as X-Client, for a request it doesn't make itself. */
  clientTag(): string | null {
    return this.client ?? null;
  }

  /** The current Bearer token, for a request the SDK doesn't make itself (a native file download). */
  async bearerToken(): Promise<string | null> {
    return this.getToken ? ((await this.getToken()) ?? null) : null;
  }

  /** Search people and posts (website /api/search; Bearer gives "already following" flags). */
  async search(q: string, signal?: AbortSignal, type: "all" | "people" | "video" | "hashtag" = "all"): Promise<SearchResults> {
    const r = await this.action<Partial<SearchResults>>("/api/search", { query: { q, type }, signal });
    return { people: r.people ?? [], posts: r.posts ?? [], tags: r.tags ?? [] };
  }

  /** The member's friends and pending requests (website /api/friends). */
  async friends(signal?: AbortSignal): Promise<FriendsList> {
    const r = await this.action<Partial<FriendsList>>("/api/friends", { signal });
    return { friends: r.friends ?? [], incoming: r.incoming ?? [], outgoing: r.outgoing ?? [] };
  }

  /** Send, accept, decline or ignore a friend request with someone. */
  friendAction(userId: string, action: "request" | "accept" | "decline" | "ignore", source: "search" | "suggestion" | "profile" | "other" = "other"): Promise<{ ok: true; state: FriendshipState }> {
    return this.action(`/api/friends/${encodeURIComponent(userId)}`, { method: "POST", body: action === "request" ? { action, source } : { action } });
  }

  /** Cancel your pending request to someone, or unfriend them. */
  friendRemove(userId: string): Promise<{ ok: true; state: FriendshipState }> {
    return this.action(`/api/friends/${encodeURIComponent(userId)}`, { method: "DELETE" });
  }

  /** People you may know (website /api/people/suggestions). */
  async peopleSuggestions(limit = 20, signal?: AbortSignal, filter: SuggestionFilter = "all"): Promise<PersonCard[]> {
    const query = filter === "all" ? { limit } : { limit, filter };
    return (await this.action<{ people?: PersonCard[] }>("/api/people/suggestions", { query, signal })).people ?? [];
  }

  /** Explore's discovery posts (website /api/explore): trending by default; by category, kind and the last week. */
  async explore(signal?: AbortSignal, q: ExploreQuery = {}): Promise<ExplorePost[]> {
    const query = { sort: q.sort ?? "trending", category: q.category ?? undefined, kind: q.kind ?? undefined, window: q.window ?? undefined, limit: q.limit, circle: q.circle ?? undefined, page: q.page || undefined };
    return (await this.action<{ posts?: ExplorePost[] }>("/api/explore", { query, signal })).posts ?? [];
  }

  /** Explore's trending topics, each with its exact public post count (website /api/explore/topics). */
  async exploreTopics(limit = 10, signal?: AbortSignal): Promise<ExploreTopic[]> {
    return (await this.action<{ topics?: ExploreTopic[] }>("/api/explore/topics", { query: { limit }, signal })).topics ?? [];
  }

  /** One post in the feed's shape (website /api/posts/[id]/feed-item; the apps never get a sensitive post). */
  async postItem(id: string, signal?: AbortSignal): Promise<FeedItem> {
    return (await this.action<{ item: FeedItem }>(`/api/posts/${encodeURIComponent(id)}/feed-item`, { signal })).item;
  }

  /** Mark my own post mature or not (refused with 409 when our team decided it). */
  setPostMature(postId: string, mature: boolean): Promise<{ ok: true; mature: boolean }> {
    return this.action(`/api/posts/${encodeURIComponent(postId)}`, { method: "PATCH", body: { mature } });
  }

  /** A post's comments, threaded, and whether the viewer may comment. */
  async comments(postId: string, signal?: AbortSignal): Promise<CommentsResponse> {
    const r = await this.action<Partial<CommentsResponse>>(`/api/posts/${encodeURIComponent(postId)}/comments`, { signal });
    return { comments: r.comments ?? [], canComment: !!r.canComment, loggedIn: !!r.loggedIn };
  }

  /** Post a comment (or a reply, with parentId). Blocks, mutes, filters and rate limits apply on the server. */
  addComment(postId: string, body: string, parentId: string | null = null, extras: CommentExtras = {}): Promise<{ ok: true; id: string }> {
    return this.action(`/api/posts/${encodeURIComponent(postId)}/comments`, { method: "POST", body: { body, parentId, ...extras } });
  }

  /** My sticker library: saved emoji and video stickers. */
  myStickers(signal?: AbortSignal): Promise<MyStickers> {
    return this.action<MyStickers>("/api/stickers", { signal });
  }
  /** Save a sticker (emoji, or anyone's video sticker) to my library, or take it out. */
  saveSticker(sticker: string, on: boolean): Promise<{ ok: true }> {
    return on ? this.action("/api/stickers", { method: "POST", body: { sticker } }) : this.action("/api/stickers", { method: "DELETE", query: { sticker } });
  }
  /** Record a video sticker I made (both files already my own uploads); it goes into my library. */
  createVideoSticker(input: VideoStickerInput): Promise<{ ok: true; sticker: VideoStickerClip }> {
    return this.action("/api/stickers/video", { method: "POST", body: input });
  }

  /** Like a comment (❤️) or take the like back. */
  likeComment(commentId: string, on: boolean): Promise<{ ok: true }> {
    return this.action(`/api/comments/${encodeURIComponent(commentId)}/like`, on ? { method: "POST", body: {} } : { method: "DELETE" });
  }

  /** The signed-in member's own profile: hero fields, figures, first posts and saved posts. */
  profile(signal?: AbortSignal): Promise<OwnProfile> {
    return this.request<OwnProfile>("/api/v1/app/profile", { signal });
  }

  /** Another member's profile (blocked, suspended or missing → a FrenzsaveError with details.reason). */
  personProfile(handle: string, signal?: AbortSignal): Promise<PersonProfile> {
    return this.request<PersonProfile>(`/api/v1/app/people/${encodeURIComponent(handle.replace(/^@/, ""))}`, { signal });
  }

  /** One page of the home feed. Pass the previous page's `nextCursor` to continue. */
  async feed(
    params: { sort?: FeedSort; cursor?: string | null; limit?: number; format?: "feed" | "reel"; type?: "ai_video"; seed?: string; signal?: AbortSignal } = {},
  ): Promise<Page<FeedResponse["items"][number]>> {
    const { data, meta } = await this.requestEnvelope<FeedResponse>("/api/v1/app/feed", {
      query: { sort: params.sort, cursor: params.cursor ?? undefined, limit: params.limit, format: params.format, type: params.type, seed: params.seed },
      signal: params.signal,
    });
    return { items: data.items, nextCursor: meta?.nextCursor ?? null };
  }

  /** Escape hatch for enveloped endpoints not yet wrapped above. Returns unwrapped `data`. */
  get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "GET" });
  }
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: "POST", body });
  }

  /* ----------------------------- core actions ---------------------------- */
  // Typed helpers for the plain (non-enveloped) REST routes that every client —
  // web, iOS, Android, desktop — shares. They return the route's JSON on success
  // and throw a FrenzsaveError (with the server's message) on failure.

  /** Like / unlike a post; a like can carry a Wow flavour (POST_REACTIONS). */
  like(postId: string, on = true, emotion?: PostReaction | null): Promise<{ ok: true }> {
    return this.action(`/api/posts/${postId}/react`, { method: on ? "POST" : "DELETE", body: on && emotion ? { type: "like", emotion } : { type: "like" } });
  }
  /** Save / unsave a post. */
  save(postId: string, on = true): Promise<{ ok: true }> {
    return this.action(`/api/posts/${postId}/react`, { method: on ? "POST" : "DELETE", body: { type: "save" } });
  }
  /** Follow / unfollow a user. */
  follow(userId: string, on = true): Promise<{ ok: true; following: boolean }> {
    return this.action(`/api/follow/${userId}`, { method: on ? "POST" : "DELETE" });
  }
  /** Repost a public post to your own profile, optionally with a recommendation caption. */
  repost(postId: string, caption?: string | null): Promise<{ ok: true; id: string | null }> {
    return this.action(`/api/posts/${postId}/repost`, { method: "POST", ...(caption ? { body: { caption } } : {}) });
  }
  /** Take back your repost. */
  unrepost(postId: string): Promise<{ ok: true }> {
    return this.action(`/api/posts/${postId}/repost`, { method: "DELETE" });
  }
  /** Mute / unmute a creator: their posts leave your feed, silently (they're never told). */
  muteCreator(userId: string, on = true): Promise<{ ok: true; muted: boolean }> {
    return this.action(`/api/mute/${userId}`, { method: on ? "POST" : "DELETE" });
  }
  /** Authorize a direct download (enforces the free daily cap server-side). */
  authorizeDownload(postId: string): Promise<{ url: string; filename: string; remaining: number | null }> {
    return this.action(`/api/posts/${postId}/download`, { method: "POST" });
  }

  /* ------------------------------- messaging ------------------------------ */

  /** The signed-in member's inbox (pinned first, then newest). Signed out → empty. */
  inbox(signal?: AbortSignal): Promise<InboxResponse> {
    return this.action<InboxResponse>("/api/messages", { method: "GET", signal });
  }
  /**
   * One thread. Opening it marks it read unless `peek`; pass the previous
   * response's `syncedAt` as `since` to get only what changed.
   */
  thread(conversationId: string, opts: { since?: string; peek?: boolean; signal?: AbortSignal } = {}): Promise<ThreadResponse> {
    return this.action<ThreadResponse>(`/api/messages/${conversationId}`, {
      method: "GET",
      query: { since: opts.since, peek: opts.peek ? 1 : undefined },
      signal: opts.signal,
    });
  }
  /** PATCH /api/profile — save the signed-in member's name, bio and website (web cookie or native Bearer). */
  updateProfile(edit: ProfileEdit): Promise<{ ok: true }> {
    return this.action(`/api/profile`, { method: "PATCH", body: edit });
  }

  /* ------------------------------- account ------------------------------- */

  /** Your country, city and who sees them. */
  async location(signal?: AbortSignal): Promise<MemberLocation | null> {
    return (await this.action<{ location: MemberLocation | null }>(`/api/profile/location`, { method: "GET", signal })).location;
  }
  /** Set or clear your country and city (both empty clears the place). */
  saveLocation(loc: MemberLocation): Promise<{ ok: true; location: MemberLocation }> {
    return this.action(`/api/profile/location`, { method: "PUT", body: loc });
  }
  /** Every privacy setting, with the website's defaults. */
  /** Frenz AI · Text to Video: the server's price for these settings (or its reason it can't be made). */
  aiVideoQuote(input: AiTextToVideoInput | AiImageToVideoInput, signal?: AbortSignal, feature: AiVideoFeature = "text_to_video"): Promise<AiQuoteAnswer> {
    return this.action<AiQuoteAnswer>("/api/ai/video/quote", { method: "POST", body: { feature, input }, signal });
  }
  /** Generate. `clientRequestId` stays the same across retries of one request, so a lost reply never pays twice. */
  async startAiVideo(input: AiTextToVideoInput | AiImageToVideoInput, clientRequestId: string, shownTotalCents?: number, feature: AiVideoFeature = "text_to_video"): Promise<{ jobId: string }> {
    return this.action<{ jobId: string }>("/api/ai/video/jobs", { method: "POST", body: { feature, input, clientRequestId, ...(shownTotalCents !== undefined ? { shownTotalCents } : {}) }, timeoutMs: 60_000 });
  }
  /** Frenz AI · Lip Sync: what's on offer (voices, languages, limits) and whether it's available. */
  lipSyncConfig(signal?: AbortSignal): Promise<LipSyncConfigView> {
    return this.action<LipSyncConfigView>("/api/ai/lip-sync/config", { signal });
  }
  lipSyncQuote(body: { selectedDurationMs: number; speechSource: "text" | "audio"; textCharacters?: number; speed?: number }, signal?: AbortSignal): Promise<LipSyncQuoteAnswer> {
    return this.action<LipSyncQuoteAnswer>("/api/ai/lip-sync/quote", { method: "POST", body, signal });
  }
  /** Opens the job and hands back where to upload its files. The same clientRequestId on a retry finds the same job. */
  createLipSyncJob(body: LipSyncCreateInput): Promise<LipSyncCreated> {
    return this.action<LipSyncCreated>("/api/ai/lip-sync/jobs", { method: "POST", body, timeoutMs: 60_000 });
  }
  /** After the uploads: start it with the server's own quote (its fields only, unchanged). */
  startLipSyncJob(id: string, quote: LipSyncQuoteView, trim: { startMs: number; endMs: number } | null): Promise<{ job: AiJob; started: boolean }> {
    const { id: qid, durationMs, speechSource, speechPath, textCharacters, routeKey, totalCents, currency, pricingConfigVersion, expiresAt } = quote;
    return this.action(`/api/ai/lip-sync/jobs/${enc(id)}/start`, { method: "POST", body: { quote: { id: qid, durationMs, speechSource, speechPath, textCharacters, routeKey, totalCents, currency, pricingConfigVersion, expiresAt }, trim, consent: true }, timeoutMs: 60_000 });
  }
  /** Frenz AI · Voice clone: limits, the free voices left this month, the next voice's price, your slots. */
  voiceCloneConfig(signal?: AbortSignal): Promise<VoiceCloneConfigView> {
    return this.action<VoiceCloneConfigView>("/api/ai/voice-clones/config", { signal });
  }
  async voiceClones(signal?: AbortSignal): Promise<VoiceCloneView[]> {
    return (await this.action<{ voices?: VoiceCloneView[] }>("/api/ai/voice-clones", { signal })).voices ?? [];
  }
  /** Opens the job and hands back one upload target per sample, in the order given. */
  createVoiceCloneJob(body: { clientRequestId: string; name: string; samples: { name: string; mimeType: string; size: number; durationMs?: number | null }[] }): Promise<VoiceCloneCreated> {
    return this.action<VoiceCloneCreated>("/api/ai/voice-clones/jobs", { method: "POST", body, timeoutMs: 60_000 });
  }
  /** After the uploads: start it, with the price the member was shown (the server refuses a different one). */
  startVoiceCloneJob(id: string, quote: { totalCents: number; pricingConfigVersion: number }): Promise<{ job: AiJob }> {
    return this.action(`/api/ai/voice-clones/jobs/${enc(id)}/start`, { method: "POST", body: { consent: true, quote: { totalCents: quote.totalCents, pricingConfigVersion: quote.pricingConfigVersion } }, timeoutMs: 60_000 });
  }
  async aiJob(id: string, signal?: AbortSignal): Promise<AiJob> {
    return (await this.action<{ job: AiJob }>(`/api/ai/jobs/${enc(id)}`, { signal })).job;
  }
  async aiJobs(cursor?: string | null, signal?: AbortSignal): Promise<{ jobs: AiJob[]; nextCursor: string | null }> {
    const r = await this.action<{ jobs?: AiJob[]; nextCursor?: string | null }>("/api/ai/jobs", { query: { cursor: cursor ?? undefined }, signal });
    return { jobs: r.jobs ?? [], nextCursor: r.nextCursor ?? null };
  }
  /** A short-lived link to a finished video (it re-signs on every call). */
  async aiResultUrl(id: string): Promise<string> {
    return (await this.action<{ url: string }>(`/api/ai/jobs/${enc(id)}/result`)).url;
  }
  /** The Frenz assistant (free, /api/assistant): the last few turns in, one reply out. */
  async assistant(messages: AssistantTurn[], signal?: AbortSignal): Promise<string> {
    return (await this.action<{ reply: string }>("/api/assistant", { method: "POST", body: { messages: messages.slice(-12) }, signal, timeoutMs: 40_000 })).reply;
  }
  /** Frenz AI's free writing tools (/api/ai/media) within the free daily allowance: describe, caption, translate. */
  aiWrite(input: AiWriteInput, signal?: AbortSignal): Promise<AiWriteResult> {
    return this.action<AiWriteResult>("/api/ai/media", { method: "POST", body: input, signal, timeoutMs: 45_000 });
  }
  /** Your story settings: who new stories go to, who may reply, resharing. */
  async storySettings(signal?: AbortSignal): Promise<StorySettings> {
    return (await this.action<{ settings: StorySettings }>("/api/stories/settings", { signal })).settings;
  }
  async saveStorySettings(patch: Partial<StorySettings>): Promise<StorySettings> {
    return (await this.action<{ settings: StorySettings }>("/api/stories/settings", { method: "PATCH", body: patch })).settings;
  }
  /** The people your stories are hidden from, newest first. */
  async storyHidden(signal?: AbortSignal): Promise<StoryHiddenPerson[]> {
    return (await this.action<{ people?: StoryHiddenPerson[] }>("/api/stories/hidden", { signal })).people ?? [];
  }
  hideStoriesFrom(userId: string): Promise<unknown> {
    return this.action("/api/stories/hidden", { method: "POST", body: { userId } });
  }
  showStoriesTo(userId: string): Promise<unknown> {
    return this.action("/api/stories/hidden", { method: "DELETE", body: { userId } });
  }
  /** How people can find you in search. */
  async discoverySettings(signal?: AbortSignal): Promise<DiscoverySettings> {
    return (await this.action<{ settings: DiscoverySettings }>("/api/discovery/settings", { signal })).settings;
  }
  saveDiscovery(patch: Partial<DiscoverySettings>): Promise<unknown> {
    return this.action("/api/discovery/settings", { method: "PATCH", body: patch });
  }
  async privacySettings(signal?: AbortSignal): Promise<PrivacySettings> {
    return (await this.action<{ settings: PrivacySettings }>(`/api/privacy`, { method: "GET", query: { all: 1 }, signal })).settings;
  }
  /** Save any subset of privacy settings. */
  savePrivacy(patch: PrivacySettings): Promise<{ ok: true }> {
    return this.action(`/api/privacy`, { method: "PATCH", body: patch });
  }
  /** Your notification settings. */
  async notificationSettings(signal?: AbortSignal): Promise<NotificationSettings> {
    return (await this.action<{ settings: NotificationSettings }>(`/api/notification-settings`, { method: "GET", signal })).settings;
  }
  /** The message, message-request and gift switches (they ride beside the notification settings). */
  async messageNotifyPrefs(signal?: AbortSignal): Promise<MessageNotifyPrefs> {
    const r = await this.action<Partial<MessageNotifyPrefs>>(`/api/notification-settings`, { signal });
    return {
      messageEmail: r.messageEmail ?? { on: true, hasPush: false, ready: false },
      messageRequest: r.messageRequest ?? { push: true, email: true, ready: false },
      giftNotify: r.giftNotify ?? { push: true, email: true, ready: false },
    };
  }
  /** Save one of those switches; each changes only itself. */
  saveMessageNotifyPref(patch: { messageEmail?: boolean; messageRequestPush?: boolean; messageRequestEmail?: boolean; giftPush?: boolean; giftEmail?: boolean }): Promise<{ ok: true }> {
    return this.action(`/api/notification-settings`, { method: "PATCH", body: patch });
  }
  /** Save any subset of notification settings. */
  saveNotificationSettings(patch: Partial<NotificationSettings>): Promise<{ ok: true }> {
    return this.action(`/api/notification-settings`, { method: "PATCH", body: patch });
  }
  /** Your own online status. */
  async myPresence(userId: string, signal?: AbortSignal): Promise<PresenceStatus> {
    const r = await this.action<{ statuses?: Record<string, string> }>(`/api/presence-status`, { method: "GET", query: { ids: userId }, signal });
    return (r.statuses?.[userId] as PresenceStatus | undefined) ?? "available";
  }
  /** Set your online status. */
  setPresence(status: PresenceStatus): Promise<{ ok: true }> {
    return this.action(`/api/presence-status`, { method: "PATCH", body: { status } });
  }
  /** Where you're signed in. */
  async sessions(signal?: AbortSignal): Promise<AccountSession[]> {
    return (await this.request<{ sessions: AccountSession[] }>(`/api/v1/app/sessions`, { signal, noDedupe: true })).sessions;
  }
  /** Sign out one session. */
  revokeSession(id: string): Promise<unknown> {
    return this.request(`/api/v1/app/sessions/${enc(id)}`, { method: "DELETE" });
  }
  /** Sign out everywhere except this device. */
  revokeOtherSessions(): Promise<{ revoked: number }> {
    return this.request(`/api/v1/app/sessions`, { method: "DELETE" });
  }
  /** Email a code for a password change (needed when you signed in without a password). */
  sendPasswordCode(): Promise<unknown> {
    return this.request(`/api/v1/app/security/password/code`, { method: "POST" });
  }
  /** Change your password; `code` when the server asks for one (FrenzsaveError details.needsCode). */
  changePassword(password: string, code?: string): Promise<{ ok: true }> {
    return this.request(`/api/v1/app/security/password`, { method: "POST", body: { password, ...(code ? { code } : {}) } });
  }
  /** "Download my data": the whole export as JSON (GET /api/account/export). */
  exportData(): Promise<Record<string, unknown>> {
    return this.action(`/api/account/export`, { method: "GET", timeoutMs: 60_000 });
  }
  /** Active stories grouped by author, as the website's rings (GET /api/stories). */
  async storyRings(scope: "all" | "friends" | "following" | "creators" = "all", signal?: AbortSignal): Promise<StoryRing[]> {
    return (await this.action<{ groups?: StoryRing[] }>(`/api/stories?scope=${scope}`, { signal })).groups ?? [];
  }
  /** Reply to a story (or react: Love it, Fire, Wow, the heart) — a DM to its author. `clientId` makes a retry the same message. */
  replyToStory(toUserId: string, text: string, opts: { storyId?: string; reaction?: boolean; clientId?: string } = {}): Promise<{ ok: true }> {
    return this.action(`/api/stories/reply`, { method: "POST", body: { toUserId, text, ...opts } });
  }
  /** The 1:1 chat a sticker gift for this story goes into — found or created only when Send is pressed. */
  storyGiftConversation(storyId: string): Promise<{ conversationId: string }> {
    return this.action(`/api/stories/${enc(storyId)}/gift-conversation`, { method: "POST" });
  }
  /** Who saw my story (the author only): real totals and the newest 200 viewers. */
  storyViewers(storyId: string, signal?: AbortSignal): Promise<StoryViewers> {
    return this.action(`/api/stories/${enc(storyId)}/views`, { signal });
  }
  /** End my own story: it leaves every ring at once. */
  deleteStory(storyId: string): Promise<{ ok: true }> {
    return this.action(`/api/stories/${enc(storyId)}`, { method: "DELETE" });
  }
  /** My story's "Allow replies" switch. */
  setStoryAllowReplies(storyId: string, allowReplies: boolean): Promise<{ ok: true; allowReplies: boolean }> {
    return this.action(`/api/stories/${enc(storyId)}`, { method: "PATCH", body: { allowReplies } });
  }
  /** Record that I watched a story. `recorded` is true only when the view row exists (the ring then counts as seen). */
  viewStory(storyId: string): Promise<{ ok: true; recorded: boolean; available: boolean }> {
    return this.action(`/api/stories/${enc(storyId)}/views`, { method: "POST" });
  }

  /* ── Exclusive (website /api/age, /api/home-preferences, /api/sub/*). Mature = suggestive, violent or strong language; never explicit. ── */

  /** My 18+ check: adult, minor or not answered yet. */
  ageState(signal?: AbortSignal): Promise<AgeState> {
    return this.action("/api/age", { signal });
  }
  /** Answer the 18+ check once: the server keeps only the outcome (and the birthday's month and day), never the full date. */
  confirmAge(birthDate: string, confirm: boolean): Promise<{ ok: true } & AgeState> {
    return this.action("/api/age", { method: "POST", body: { birthDate, confirm } });
  }
  /** Whether posts labelled Mature are shown to me (off by default; 18+ only). */
  async matureContent(signal?: AbortSignal): Promise<boolean> {
    return (await this.action<{ preferences?: { sensitiveContent?: boolean } }>("/api/home-preferences", { signal })).preferences?.sensitiveContent === true;
  }
  setMatureContent(on: boolean): Promise<unknown> {
    return this.action("/api/home-preferences", { method: "PATCH", body: { sensitiveContent: on } });
  }
  /** The Exclusive feed: my subscriptions' posts, and (first page) creators to discover. */
  exclusiveFeed(opts: { cursor?: string | null; seed?: string | null; signal?: AbortSignal } = {}): Promise<ExclusiveFeedPage> {
    const q = new URLSearchParams();
    if (opts.cursor) q.set("cursor", opts.cursor);
    if (opts.seed) q.set("seed", opts.seed);
    const qs = q.toString();
    return this.action(`/api/sub/feed${qs ? `?${qs}` : ""}`, { signal: opts.signal });
  }
  /**
   * Open an Exclusive post's files. Refusals carry `details.code`: "age_required" (answer the 18+ check first) or
   * "mature_off" (Mature is turned off in my settings); a 403 without a code means I don't have access.
   */
  openExclusivePost(postId: string, signal?: AbortSignal): Promise<ExclusivePostOpen> {
    return this.action(`/api/sub/posts/${enc(postId)}`, { signal });
  }
  /** Like or unlike an Exclusive post (subscribers and the creator). */
  likeExclusive(postId: string, like: boolean): Promise<{ ok: true }> {
    return this.action(`/api/sub/posts/${enc(postId)}/like`, { method: "POST", body: { like } });
  }
  /** Ask a "price on inquiry" creator: opens the chat with my opener and their auto message. */
  inquire(creatorId: string): Promise<{ conversationId: string; autoSent: boolean }> {
    return this.action("/api/sub/inquire", { method: "POST", body: { creatorId } });
  }

  /** A creator's Exclusive gallery: locked covers for a visitor, the posts for a subscriber or the creator. */
  subGallery(creatorId: string, before?: string | null, signal?: AbortSignal): Promise<SubGalleryPage> {
    return this.action(`/api/sub/posts`, { query: { creator: creatorId, ...(before ? { before } : {}) }, signal });
  }
  /** Subscribe from my Frenz Coin wallet: I name the duration (and promotion); the server prices it. Not on iPhone. */
  subWalletPay(input: { creatorId: string; months?: 1 | 3 | 6 | 12; promotionId?: string | null; autoRenew?: boolean }): Promise<SubWalletPayResult> {
    return this.action("/api/sub/wallet-pay", { method: "POST", body: input });
  }
  /** My own Exclusive settings (I am the creator): price or inquiry, the auto message, setup step, live / paused. */
  saveExclusiveSettings(patch: { priceCents?: number; step?: number; complete?: boolean; active?: boolean; pricingMode?: "price" | "inquiry"; inquiryMessage?: string | null }): Promise<{ ok: true; settings?: ExclusiveOwnerSettings }> {
    return this.action("/api/members", { method: "POST", body: { op: "settings", ...patch } });
  }
  /** A five-minute upload link into my own private Exclusive folder. */
  exclusiveUploadLink(kind: "image" | "video", ext: string): Promise<{ ok: true; uploadUrl: string; key: string }> {
    return this.action("/api/sub/posts/upload", { method: "POST", body: { kind, ext } });
  }
  /** A big Exclusive video in pieces: start (a link per piece), complete, or abort. */
  exclusiveMultipart<S extends ExclusiveMultipartStep>(step: S): Promise<S["action"] extends "start" ? { ok: true; key: string; uploadId: string; partBytes: number; parts: string[] } : { ok: true; key?: string }> {
    return this.action("/api/sub/posts/upload/multipart", { method: "POST", body: step });
  }
  /** Publish an Exclusive post from files already in my private folder (refused with code age_required for Mature before the 18+ check). */
  createExclusivePost(input: ExclusivePostInput): Promise<{ ok: true; id: string; audience: "locked" | "hidden"; mature: boolean }> {
    return this.action("/api/sub/posts", { method: "POST", body: input });
  }
  /** My Exclusive earnings: balances, the ledger and the withdrawal rules. */
  subEarnings(signal?: AbortSignal): Promise<SubEarningsView> {
    return this.action("/api/sub/earnings", { signal });
  }
  /** My Exclusive analytics for 7, 30 or 90 days. */
  subEarningsOverview(days: 7 | 30 | 90, signal?: AbortSignal): Promise<SubEarningsOverview> {
    return this.action("/api/sub/earnings/overview", { query: { days: String(days) }, signal });
  }
  /** Stop renewing at the end of the paid period, or take that back. Never changes access or money. */
  setSubRenewal(creatorId: string, renew: boolean): Promise<{ ok: true }> {
    return this.action("/api/sub/subscriptions", { method: "POST", body: { op: renew ? "resume" : "cancel", creatorId } });
  }

  /* ── Create (the website's composers; app/api/compose/* and POST /api/stories) ── */
  /** The draft for this composer session, made once per clientDraftId (a retry finds it). */
  async openDraft(clientDraftId: string): Promise<ComposeDraft> {
    return (await this.action<{ draft: ComposeDraft }>(`/api/compose/draft`, { method: "POST", body: { clientDraftId } })).draft;
  }
  saveDraftFields(draftId: string, fields: ComposeFields): Promise<{ ok: true }> {
    return this.action(`/api/compose/draft`, { method: "PATCH", body: { draftId, fields } });
  }
  discardDraft(draftId: string): Promise<{ ok: true }> {
    return this.action(`/api/compose/draft`, { method: "DELETE", query: { id: draftId } });
  }
  /** Tell the draft a file is coming; answers where to send it. */
  registerMedia(draftId: string, m: { kind: ComposeMediaKind; mime: string; sizeBytes: number; width?: number | null; height?: number | null; durationMs?: number | null }): Promise<{ media: ComposeMedia; upload: ComposeUploadPlan }> {
    return this.action(`/api/compose/media`, { method: "POST", body: { draftId, ...m } });
  }
  /** Links for the pieces of a big video still to send (`done` = pieces storage already holds). */
  mediaPartLinks(mediaId: string): Promise<{ done: number[]; links: { n: number; url: string }[] }> {
    return this.action(`/api/compose/media/parts`, { method: "POST", body: { mediaId } });
  }
  /** A fresh one-PUT link, after the first expired. */
  async mediaPutLink(mediaId: string): Promise<string> {
    return (await this.action<{ uploadUrl: string }>(`/api/compose/media/parts`, { method: "POST", body: { mediaId, single: true } })).uploadUrl;
  }
  /** Storage has the bytes: the server checks, then marks the file uploaded. */
  async completeMedia(mediaId: string, thumbnailUrl?: string | null): Promise<ComposeMedia> {
    return (await this.action<{ media: ComposeMedia }>(`/api/compose/media/complete`, { method: "POST", body: { mediaId, thumbnailUrl } })).media;
  }
  removeMedia(mediaId: string): Promise<{ ok: true }> {
    return this.action(`/api/compose/media`, { method: "DELETE", query: { id: mediaId } });
  }
  reorderMedia(draftId: string, order: string[]): Promise<{ ok: true }> {
    return this.action(`/api/compose/reorder`, { method: "POST", body: { draftId, order } });
  }
  /** Post it (or schedule it). Exactly once: a retry answers with the same post. */
  publishDraft(draftId: string): Promise<{ postId: string; status: "published" | "scheduled" | "processing"; already?: boolean }> {
    return this.action(`/api/compose/publish`, { method: "POST", body: { draftId } });
  }
  /** Three caption ideas for the draft's media. */
  async captionIdeas(draftId: string, seed: number): Promise<{ text: string; style: string }[]> {
    return (await this.action<{ captions: { text: string; style: string }[] }>(`/api/compose/captions`, { method: "POST", body: { draftId, seed } })).captions;
  }
  /** Where a reel's or story's file goes. */
  presignUpload(kind: "video" | "image" | "audio" | "document", ext: string): Promise<MediaUploadPlan> {
    return this.request<MediaUploadPlan>(`/api/uploads/presign`, { method: "POST", body: { kind, ext } });
  }
  /** Publish a reel, a story, or a single-file post from an uploaded file. */
  publishStory(body: StoryPublish): Promise<{ ok: true; storyId: string | null; postId: string | null; storySkipped?: string }> {
    return this.action(`/api/stories`, { method: "POST", body, timeoutMs: 60_000 });
  }
  /** Whether account deletion is requested, and when it purges. */
  deletionState(signal?: AbortSignal): Promise<DeletionState> {
    return this.action(`/api/account/delete`, { method: "GET", signal });
  }
  /** Request account deletion (a grace period applies; refused while money is still held). */
  requestDeletion(): Promise<DeletionState & { ok: true }> {
    return this.action(`/api/account/delete`, { method: "POST" });
  }
  /** Cancel a pending deletion. */
  cancelDeletion(): Promise<{ ok: true }> {
    return this.action(`/api/account/delete`, { method: "DELETE" });
  }
  /** Block someone. */
  block(userId: string): Promise<{ ok: true }> {
    return this.action(`/api/block/${enc(userId)}`, { method: "POST" });
  }
  /** Unblock someone. */
  unblock(userId: string): Promise<{ ok: true }> {
    return this.action(`/api/block/${enc(userId)}`, { method: "DELETE" });
  }

  /**
   * Send a message, optionally as a reply (`replyToId`). `clientId` makes a retried send safe (the server dedupes on
   * it). `attachments` (≤10, uploaded first with presignUpload) and `metadata` (a place or a friend) may go with an
   * empty body.
   */
  sendMessage(input: { conversationId: string; body: string; clientId: string; replyToId?: string; attachments?: ChatAttachmentInput[]; metadata?: ChatShareMeta; encryptionIv?: string }): Promise<{ ok: true; id: string; duplicate: boolean }> {
    return this.action(`/api/messages`, { method: "POST", body: input });
  }

  /* ── Secret Chats (end-to-end encrypted; the server only ever sees public keys and ciphertext) ── */

  /** Someone's Secret Chat public key (base64 SPKI, P-256), or null when they haven't set Secret Chats up. */
  async secretPublicKey(userId: string, signal?: AbortSignal): Promise<string | null> {
    const r = await this.action<{ publicKey?: string | null }>(`/api/messages/keys/${enc(userId)}`, { signal });
    return r.publicKey ?? null;
  }
  /** Publish this device's public key; it becomes the one others encrypt to (one device per account, migration 0062). */
  uploadSecretPublicKey(publicKey: string): Promise<{ ok: true }> {
    return this.action(`/api/messages/keys`, { method: "POST", body: { publicKey } });
  }
  /** Open (or create) the Secret Chat with one person; 409 when they haven't set Secret Chats up. */
  startSecretChat(recipientId: string): Promise<{ ok: true; id: string }> {
    return this.action(`/api/messages/secret`, { method: "POST", body: { recipientId } });
  }

  /** Open (or create) the direct chat with one person; the website's /messages/new/[id] for the apps. */
  startDirectChat(recipientId: string): Promise<{ ok: true; id: string }> {
    return this.action(`/api/conversations/direct`, { method: "POST", body: { recipientId } });
  }
  /** Create a group chat. */
  createGroup(title: string, memberIds: string[]): Promise<{ ok: true; id: string }> {
    return this.action(`/api/conversations`, { method: "POST", body: { title, memberIds } });
  }
  /** Rename a group (owner/admin). */
  renameGroup(conversationId: string, title: string): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}`, { method: "PATCH", body: { title } });
  }
  /** Mute, pin, archive or hide a chat for yourself. */
  /* ── Frenz Coin wallet and gifts ── */

  /** Your Frenz Coin wallet (balance only: the app never moves coins except a gift or a conversion you confirm). */
  async coinWallet(signal?: AbortSignal): Promise<CoinWallet> {
    const r = await this.action<CoinWallet>(`/api/coin/wallet`, { signal });
    const d: Partial<CoinWallet["deposits"]> = r.deposits ?? {};
    return {
      enabled: !!r.enabled,
      centsPerCoin: r.centsPerCoin || 100,
      walletNumber: r.walletNumber ?? null,
      hideBalance: !!r.hideBalance,
      availableCents: r.availableCents ?? 0,
      pendingCents: r.pendingCents ?? 0,
      heldCents: r.heldCents ?? 0,
      totalCents: r.totalCents ?? 0,
      nextReleaseAt: r.nextReleaseAt ?? null,
      deposits: { enabled: !!d.enabled, holdHours: d.holdHours ?? 0, minCents: d.minCents ?? 0, maxCents: d.maxCents ?? 0 },
    };
  }
  /** Start adding Frenz Coins: the server records the attempt and returns the Bachs checkout to open. Nothing is credited yet. */
  startCoinDeposit(amountCents: number, idempotencyKey: string): Promise<CoinDepositStart> {
    return this.action(`/api/coin/deposits`, { method: "POST", body: { amountCents, idempotencyKey } });
  }
  /** Back from the checkout: ask the server, which asks Bachs. A redirect is never proof of payment. */
  verifyCoinDeposit(reference: string): Promise<CoinDepositCheck> {
    return this.action(`/api/coin/deposits/verify`, { method: "POST", body: { reference } });
  }
  /** How to add Frenz Coins by bank transfer: the Frenz account number and your wallet number for the narration. */
  bankTransferInfo(signal?: AbortSignal): Promise<BankTransferInfo> {
    return this.action<BankTransferInfo>(`/api/coin/bank-transfer`, { signal });
  }
  /** Gift cards and codes you can buy from your wallet. */
  async storeProducts(signal?: AbortSignal): Promise<StoreProduct[]> {
    return (await this.action<{ products?: StoreProduct[] }>(`/api/store/products`, { signal })).products ?? [];
  }
  /** Your code orders, newest first (no codes: open one with revealStoreCode). */
  async storeOrders(signal?: AbortSignal): Promise<StoreOrder[]> {
    return (await this.action<{ orders?: StoreOrder[] }>(`/api/store/orders`, { signal })).orders ?? [];
  }
  /** Buy a code from your wallet. The server prices it again; a changed price or a short wallet is refused, nothing taken. */
  async buyStoreProduct(input: StoreBuyInput): Promise<StoreOrder> {
    return (await this.action<{ order: StoreOrder }>(`/api/store/orders`, { method: "POST", body: { ...input } })).order;
  }
  /** One of your orders, as it stands now (the server checks with the supplier while it's being secured). */
  async storeOrder(id: string, signal?: AbortSignal): Promise<StoreOrder> {
    return (await this.action<{ order: StoreOrder }>(`/api/store/orders/${enc(id)}`, { signal })).order;
  }
  /** The delivered code, to its buyer only. Every opening is logged. */
  /** 0358: the operators for a phone number, best match first. */
  lookupTopupNumber(mobileNumber: string): Promise<TopupLookup> {
    return this.action<TopupLookup>(`/api/topups/lookup`, { method: "POST", body: { mobileNumber } });
  }
  /** 0358: an operator's airtime and data plans, or a country's bills (ISO alpha-3), priced in coin cents. */
  async topupPlans(by: { operatorId: string } | { country: string }, signal?: AbortSignal): Promise<TopupPlan[]> {
    const q = "operatorId" in by ? `operatorId=${enc(by.operatorId)}` : `country=${enc(by.country)}`;
    return (await this.action<{ plans?: TopupPlan[] }>(`/api/topups/plans?${q}`, { signal })).plans ?? [];
  }
  /** 0358: pay for a plan from the wallet. Follow the order with storeOrder(id). */
  async buyTopup(input: TopupBuyInput): Promise<StoreOrder> {
    return (await this.action<{ order: StoreOrder }>(`/api/topups/orders`, { method: "POST", body: { ...input }, timeoutMs: 45_000 })).order;
  }
  revealStoreCode(id: string): Promise<StoreCode> {
    return this.action<StoreCode>(`/api/store/orders/${enc(id)}/reveal`, { method: "POST", body: {} });
  }
  /* ---- ad campaigns (the website's advertiser routes; the app pays from the wallet) ---- */
  /** Create or update the draft. Format, placement and length are re-checked against the live catalog. */
  saveAdDraft(input: AdDraftInput): Promise<{ campaignId: string }> {
    return this.action<{ campaignId: string }>(`/api/ads/advertiser/draft`, { method: "POST", body: { ...input } });
  }
  /** Discard an unpaid draft (kept as cancelled). */
  async discardAdDraft(campaignId: string): Promise<void> {
    await this.action(`/api/ads/advertiser/draft`, { method: "DELETE", body: { campaignId } });
  }
  /** A signed upload target for the draft's picture. */
  adUploadTicket(input: { campaignId: string; mediaType: "image"; mimeType: string; sizeBytes: number }): Promise<AdUploadTicket> {
    return this.action<AdUploadTicket>(`/api/ads/advertiser/upload`, { method: "POST", body: { ...input } });
  }
  /** The server reads the uploaded bytes and decides. */
  finalizeAdUpload(creativeId: string): Promise<AdUploadResult> {
    return this.action<AdUploadResult>(`/api/ads/advertiser/upload/finalize`, { method: "POST", body: { creativeId } });
  }
  /** Submit for payment: the server checks the link and the picture and locks the price. */
  submitAdCampaign(input: AdSubmitInput): Promise<AdQuote> {
    // the server checks the link (up to 10 redirects in 8 s) before it locks the price
    return this.action<AdQuote>(`/api/ads/advertiser/submit`, { method: "POST", body: { ...input }, timeoutMs: 45_000 });
  }
  /** 0363: can this post be promoted, where would it show, and the Everywhere menu. */
  promoteMenu(postId: string, signal?: AbortSignal): Promise<PromoteMenu> {
    return this.action<PromoteMenu>(`/api/ads/promote`, { query: { post: postId }, signal });
  }
  /** 0363: make the ad from the post — nothing is uploaded. Then submitPromotion, then payAdCampaign. */
  createPromotion(input: PromoteInput): Promise<{ campaignId: string; placements: string[] }> {
    return this.action<{ campaignId: string; placements: string[] }>(`/api/ads/promote`, { method: "POST", body: { ...input }, timeoutMs: 45_000 });
  }
  /** 0363: lock the promotion's price; the answer is what payAdCampaign charges. */
  submitPromotion(input: { campaignId: string; rulesAccepted: boolean; rulesVersion: string; deviceId?: string | null }): Promise<AdQuote> {
    return this.action<AdQuote>(`/api/ads/promote/submit`, { method: "POST", body: { ...input }, timeoutMs: 45_000 });
  }
  /**
   * Pay the locked quote. `wallet: true` pays from the Frenz Coin wallet (region "world" on the server); a quote the free
   * credit covers in full is sent with no region. Never an amount — only which campaign and which quote.
   */
  payAdCampaign(input: { campaignId: string; quoteId: string; wallet: boolean }): Promise<AdPaymentStart> {
    return this.action<AdPaymentStart>(`/api/ads/payment/create`, { method: "POST", body: { campaignId: input.campaignId, quoteId: input.quoteId, ...(input.wallet ? { region: "world" } : {}) } });
  }
  /** One of your ad payments, as it stands. */
  adPayment(reference: string, signal?: AbortSignal): Promise<AdPaymentView> {
    return this.action<AdPaymentView>(`/api/ads/payment/${enc(reference)}`, { signal });
  }
  /** Pause or resume a paid campaign. `version` is the row's version you saw (a stale one is refused). */
  async setAdCampaignPaused(input: { campaignId: string; pause: boolean; version: number }): Promise<void> {
    await this.action(`/api/ads/advertiser/manage`, { method: "POST", body: { action: input.pause ? "pause" : "resume", campaignId: input.campaignId, version: input.version } });
  }
  /** Your Frenz Coin activity, newest first. */
  async coinHistory(cursor?: string | null, signal?: AbortSignal): Promise<Page<CoinEntry>> {
    const r = await this.action<{ items?: CoinEntry[]; next?: string | null }>(`/api/coin/history`, { query: { cursor: cursor ?? undefined }, signal });
    return { items: r.items ?? [], nextCursor: r.next ?? null };
  }
  /** One section of your own profile hub (reputation, achievements, health, analytics, journey, capsules, journal, friends, activity). */
  profileHub<K extends ProfileHubKey>(key: K, signal?: AbortSignal): Promise<Extract<HubSection, { key: K }>> {
    return this.request<Extract<HubSection, { key: K }>>(`/api/v1/app/profile/hub/${key}`, { signal });
  }
  /** Seal a time capsule: readable only from `unlockAt` (at least an hour away). */
  sealTimeCapsule(input: { title: string; message: string; unlockAt: string }): Promise<{ sealed: true }> {
    return this.request<{ sealed: true }>("/api/v1/app/time-capsules", { method: "POST", body: input });
  }
  /** Write a private journal entry (only you can ever read it). */
  writeJournal(input: { content: string; mood?: string | null }): Promise<{ saved: true }> {
    return this.request<{ saved: true }>("/api/v1/app/journal", { method: "POST", body: input });
  }
  /** The sticker gallery, your Gift Coin balance, and whether gifting is set up. */
  async giftGallery(signal?: AbortSignal): Promise<GiftGallery> {
    const r = await this.action<Partial<GiftGallery>>(`/api/gift/gallery`, { signal });
    return { stickers: r.stickers ?? [], wallet: r.wallet ?? { available: 0, pending: 0, nextReleaseAt: null }, giftingReady: !!r.giftingReady };
  }
  /** Gifts you received or sent, newest first. */
  async giftHistory(box: GiftBox, cursor?: string | null, signal?: AbortSignal): Promise<Page<GiftHistoryItem> & { counts: { received: number | null; sent: number | null } }> {
    const r = await this.action<{ items?: GiftHistoryItem[]; next?: string | null; counts?: { received: number | null; sent: number | null } }>(`/api/gift/history`, { query: { box, cursor: cursor ?? undefined }, signal });
    return { items: r.items ?? [], nextCursor: r.next ?? null, counts: r.counts ?? { received: null, sent: null } };
  }
  /** The 1:1 chat a gift to this person goes into, found or created when Send is pressed (every message rule applies). */
  giftConversation(to: string): Promise<{ conversationId: string }> {
    return this.action(`/api/gift/conversation`, { method: "POST", body: { to } });
  }
  /** Send 1–10 of one sticker in a chat, with an optional note. No PIN: the app asks "are you sure?" first. */
  sendGift(input: GiftSendInput): Promise<GiftSendResult> {
    return this.action(`/api/gift/send`, { method: "POST", body: { ...input } });
  }
  /** The rules a conversion preview is drawn with (null when conversion isn't set up). */
  async conversionRules(signal?: AbortSignal): Promise<ConversionRules | null> {
    const r = await this.action<{ configured?: boolean; rules?: ConversionRules | null }>(`/api/gift/convert`, { signal });
    return r.configured && r.rules ? r.rules : null;
  }
  /** Convert between your own Frenz Coins and Gift Coins at the server's rate; a changed rate is refused. */
  convertCoins(input: { direction: ConversionDirection; amount: number; idempotencyKey: string; expectedVersion: number }): Promise<ConversionResult> {
    return this.action(`/api/gift/convert`, { method: "POST", body: input });
  }

  /** A chat's shared settings (theme, disappearing messages, the other member) for its options sheet. */
  chatSettings(conversationId: string, signal?: AbortSignal): Promise<ChatSettings> {
    return this.action<ChatSettings>(`/api/conversations/${enc(conversationId)}`, { signal });
  }
  /** Change a chat's shared theme or disappearing-messages timer (null = off / the default look). */
  saveChatSettings(conversationId: string, patch: { theme?: ChatTheme | null; disappearAfterSeconds?: number | null; wallpaperUrl?: string | null; title?: string; avatarUrl?: string | null; onlyAdminsCanSend?: boolean }): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}`, { method: "PATCH", body: patch });
  }
  /** Your own look for one chat — the "Only you" wallpaper (it shows instead of the shared one). */
  async chatAppearance(conversationId: string, signal?: AbortSignal): Promise<{ wallpaperUrl: string | null }> {
    const r = await this.action<{ appearance?: { wallpaperUrl?: string | null } }>(`/api/chat-appearance-preferences`, { query: { conversationId }, signal });
    return { wallpaperUrl: r.appearance?.wallpaperUrl ?? null };
  }
  /** Set or clear (null) your own wallpaper for one chat; the picture must be uploaded first (presignUpload). */
  saveChatAppearance(conversationId: string, patch: { wallpaperUrl: string | null }): Promise<unknown> {
    return this.action(`/api/chat-appearance-preferences`, { method: "PATCH", body: { conversationId, ...patch } });
  }
  /** A chat's Media, links & files (newest first, 60 a page): pass the last page's nextBefore for the next. */
  chatMedia(conversationId: string, tab: ChatMediaTab, before?: string | null, signal?: AbortSignal): Promise<ChatMediaPage> {
    return this.action<ChatMediaPage>(`/api/conversations/${encodeURIComponent(conversationId)}/media`, { query: before ? { tab, before } : { tab }, signal });
  }
  /** Report a post, comment or member for review. */
  report(targetType: ReportTarget, targetId: string, reason: string, note?: string): Promise<{ ok: true }> {
    return this.action(`/api/report`, { method: "POST", body: note ? { targetType, targetId, reason, note } : { targetType, targetId, reason } });
  }
  setChatPrefs(conversationId: string, prefs: ChatPrefs): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}/me`, { method: "PATCH", body: prefs });
  }
  /** A group's members and their roles. */
  async groupMembers(conversationId: string, signal?: AbortSignal): Promise<ChatMember[]> {
    const r = await this.action<{ members?: ChatMember[] }>(`/api/conversations/${enc(conversationId)}/members`, { signal });
    return r.members ?? [];
  }
  /** Add people to a group. */
  addGroupMembers(conversationId: string, userIds: string[]): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}/members`, { method: "POST", body: { userIds } });
  }
  /** Make a member an admin or a plain member, or hand the group to them ("owner"); the server checks who may. */
  setGroupRole(conversationId: string, userId: string, role: "owner" | "admin" | "member"): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}/members/${enc(userId)}`, { method: "PATCH", body: { role } });
  }
  /** Leave a group (pass your own id) or remove someone from it (owner/admin). An owner must hand the group over first. */
  removeGroupMember(conversationId: string, userId: string): Promise<{ ok: true }> {
    return this.action(`/api/conversations/${enc(conversationId)}/members/${enc(userId)}`, { method: "DELETE" });
  }

  /** React to a message (one reaction per member; a new emoji replaces yours). */
  reactToMessage(messageId: string, emoji: string): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}/reactions`, { method: "POST", body: { emoji } });
  }
  /** Remove your reaction. */
  unreactToMessage(messageId: string): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}/reactions`, { method: "DELETE" });
  }
  /** Who reacted, and with what. */
  async messageReactors(messageId: string, signal?: AbortSignal): Promise<ChatReactor[]> {
    const r = await this.action<{ reactors?: ChatReactor[] }>(`/api/messages/msg/${enc(messageId)}/reactions`, { signal });
    return r.reactors ?? [];
  }
  /** Edit your own message. */
  editMessage(messageId: string, body: string): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}`, { method: "PATCH", body: { body } });
  }
  /** Unsend your own message (everyone sees "Message deleted"). */
  unsendMessage(messageId: string): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}`, { method: "DELETE" });
  }
  /** Pin or unpin a message in its chat. */
  pinMessage(messageId: string, pinned: boolean): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}/pin`, { method: pinned ? "POST" : "DELETE" });
  }
  /** Star or unstar a message for yourself. */
  starMessage(messageId: string, starred: boolean): Promise<{ ok: true }> {
    return this.action(`/api/messages/msg/${enc(messageId)}/star`, { method: starred ? "POST" : "DELETE" });
  }
  /** Forward a message to up to 20 chats. */
  forwardMessage(messageId: string, conversationIds: string[]): Promise<{ ok: true; sent: number }> {
    return this.action(`/api/messages/msg/${enc(messageId)}/forward`, { method: "POST", body: { to: conversationIds } });
  }
  /** Every message you starred, newest first. */
  async starredMessages(signal?: AbortSignal): Promise<ChatSearchHit[]> {
    const r = await this.action<{ items?: ChatSearchHit[] }>(`/api/messages/starred`, { signal });
    return r.items ?? [];
  }
  /** Search your messages, everywhere or in one chat. */
  async searchMessages(q: string, conversationId?: string, signal?: AbortSignal): Promise<ChatSearchHit[]> {
    const r = await this.action<{ results?: ChatSearchHit[] }>(`/api/messages/search`, { query: { q, conversationId }, signal });
    return r.results ?? [];
  }
  /** Create a poll in a chat (2–6 options). */
  createPoll(conversationId: string, question: string, options: string[]): Promise<{ ok: true; messageId: string; pollId: string }> {
    return this.action(`/api/messages/polls`, { method: "POST", body: { conversationId, question, options } });
  }
  /** A poll's live tally and your own vote. */
  poll(pollId: string, signal?: AbortSignal): Promise<ChatPoll> {
    return this.action<ChatPoll>(`/api/messages/polls/${enc(pollId)}`, { signal });
  }
  /** Vote in a poll (a second vote replaces the first). */
  votePoll(pollId: string, optionIndex: number): Promise<{ ok: true }> {
    return this.action(`/api/messages/polls/${enc(pollId)}/vote`, { method: "POST", body: { optionIndex } });
  }
  /** Ask the server for a "… is typing" push to the other person while their app is closed (rate-limited there). */
  typingPush(conversationId: string): Promise<{ sent: boolean }> {
    return this.action(`/api/messages/${enc(conversationId)}/typing`, { method: "POST" });
  }

  /**
   * Call a plain REST action route (the existing `{ ok: true, ... }` / `{ error }`
   * endpoints, not the enveloped `/api/v1/app/*` ones). Injects auth + client tag,
   * applies the timeout, and normalizes failures into a FrenzsaveError.
   */
  async action<T = { ok: true }>(
    path: string,
    opts: { method?: RequestOptions["method"]; body?: unknown; query?: RequestOptions["query"]; signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<T> {
    // A read is retried when the connection drops or the server stumbles — the phone's radio is often not ready
    // for the first request after the app opens. A write never is: it might have landed, and must not run twice.
    const read = (opts.method ?? (opts.body !== undefined ? "POST" : "GET")) === "GET";
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.actionOnce<T>(path, opts);
      } catch (err) {
        const retriable = read && err instanceof FrenzsaveError && ACTION_RETRYABLE.has(err.code);
        if (!retriable || attempt >= ACTION_READ_RETRIES || opts.signal?.aborted) throw err;
        await sleep(ACTION_BACKOFF_MS[attempt] ?? 2500, opts.signal);
      }
    }
  }

  private async actionOnce<T>(
    path: string,
    opts: { method?: RequestOptions["method"]; body?: unknown; query?: RequestOptions["query"]; signal?: AbortSignal; timeoutMs?: number },
  ): Promise<T> {
    const url = this.buildUrl(path, opts.query);
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.client) headers["X-Client"] = this.client;
    // the app's install id rides on the action routes too: Frenz AI's complimentary creation counts it per phone (the
    // app keeps no cookie, so without it every quote read "pending" and nothing was ever free — 2026-12-19)
    const device = await this.deviceId();
    if (device) headers["X-Frenz-Device"] = device;
    const token = this.getToken ? await this.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";

    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new DOMExceptionLike("timeout")), opts.timeoutMs ?? this.timeoutMs);

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        // no method given: a read is GET, a call with a body is POST (reads used to go out as POST and were refused)
        method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = (e as { message?: string })?.message === "timeout" || ctrl.signal.reason === "timeout";
      throw new FrenzsaveError(timedOut ? "timeout" : "network", timedOut ? "Request timed out." : "Network request failed.", 0);
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }

    let json: Record<string, unknown> | null = null;
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      /* non-JSON */
    }
    if (res.ok) return (json ?? { ok: true }) as T;
    // compose routes answer { error: code, message: words }; the others { error: words }
    const message = typeof json?.message === "string" ? (json.message as string) : typeof json?.error === "string" ? (json.error as string) : `Request failed (${res.status}).`;
    // the JSON body rides along as `details` (e.g. account deletion's 409 lists its `reasons`)
    throw new FrenzsaveError(res.status >= 500 ? "upstream_error" : "bad_request", message, res.status, json ?? undefined);
  }

  /* ------------------------------ internals ------------------------------ */

  private async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return (await this.requestEnvelope<T>(path, options)).data;
  }

  private requestEnvelope<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    const method = options.method ?? "GET";
    const url = this.buildUrl(path, options.query);
    const dedupe = method === "GET" && !options.noDedupe;

    if (dedupe) {
      const existing = this.inflight.get(url) as Promise<{ data: T; meta?: ApiEnvelopeMeta }> | undefined;
      if (existing) return existing;
    }

    const promise = this.execute<T>(method, url, options).finally(() => {
      if (dedupe) this.inflight.delete(url);
    });
    if (dedupe) this.inflight.set(url, promise);
    return promise;
  }

  private async execute<T>(method: string, url: string, options: RequestOptions): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    let attempt = 0;
    for (;;) {
      try {
        return await this.once<T>(method, url, options);
      } catch (err) {
        const retriable = err instanceof FrenzsaveError && RETRYABLE.has(err.code);
        if (!retriable || attempt >= this.maxRetries || options.signal?.aborted) throw err;
        const backoff = Math.min(2000, 250 * 2 ** attempt) + Math.random() * 150;
        await sleep(backoff, options.signal);
        attempt++;
      }
    }
  }

  private async once<T>(method: string, url: string, options: RequestOptions): Promise<{ data: T; meta?: ApiEnvelopeMeta }> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.client) headers["X-Client"] = this.client;
    const device = await this.deviceId();
    if (device) headers["X-Frenz-Device"] = device;
    const token = this.getToken ? await this.getToken() : null;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    // Compose the caller's signal with our timeout.
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    options.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(new DOMExceptionLike("timeout")), options.timeoutMs ?? this.timeoutMs);

    let res: Response;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      const timedOut = (e as { message?: string })?.message === "timeout" || ctrl.signal.reason === "timeout";
      throw new FrenzsaveError(timedOut ? "timeout" : "network", timedOut ? "Request timed out." : "Network request failed.", 0);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
    }

    const requestId = res.headers.get("X-Request-Id") ?? undefined;
    let json: ApiEnvelope<T> | null = null;
    try {
      json = (await res.json()) as ApiEnvelope<T>;
    } catch {
      /* non-JSON body */
    }

    if (json && json.ok) return { data: json.data, meta: json.meta };
    if (json && !json.ok) {
      throw new FrenzsaveError(json.error.code, json.error.message, res.status, json.error.details, requestId);
    }
    // Non-enveloped failure (proxy error, etc.).
    throw new FrenzsaveError(res.status >= 500 ? "upstream_error" : "bad_request", `Unexpected response (${res.status}).`, res.status, undefined, requestId);
  }

  private buildUrl(path: string, query?: RequestOptions["query"]): string {
    const u = new URL(path.startsWith("http") ? path : `${this.baseUrl}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
      }
    }
    return u.toString();
  }
}

type ApiEnvelopeMeta = NonNullable<Extract<ApiEnvelope<unknown>, { ok: true }>["meta"]>;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new FrenzsaveError("network", "Aborted.", 0));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new FrenzsaveError("network", "Aborted.", 0));
    }, { once: true });
  });
}

/** Minimal stand-in so `abort(reason)` carries a recognizable message everywhere. */
class DOMExceptionLike extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AbortError";
  }
}

function enc(segment: string): string {
  return encodeURIComponent(segment);
}
