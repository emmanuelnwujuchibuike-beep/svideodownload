/**
 * API Registry — the declared manifest of the public HTTP API (`/api/v1`).
 *
 * The brief's "API Registry™". Every versioned endpoint is one row here: method,
 * path, auth model, category and a one-line description. It is a CATALOGUE (the
 * route files remain the behaviour), kept from drifting by `api-registry.test.ts`,
 * which asserts every declared endpoint maps to a route file that actually exports
 * that method. So a renamed/removed route, or a method that moved, fails the suite.
 *
 * Auth models, deliberately distinct:
 *   - `api-key`  — the developer API (`Authorization: Bearer <key>`, `lib/api/auth`).
 *   - `session`  — the app's own backend (cookie on web, bearer token on native;
 *                  `lib/api/authenticate`). One backend, four clients (see the SDK).
 *   - `session-optional` — answers signed-out visitors too, with less (Frenz Exclusive:
 *                  the locked gallery shows covers and counts, never content).
 *   - `admin`    — an administrator session, re-checked from the database per request
 *                  (`lib/admin/require-admin`). Anyone else gets 404 or 403.
 *
 * Since Frenz Exclusive Part 2 (2026-10-16) the subscription routes (`/api/sub/*`) are
 * catalogued here too (AGENTS.md: "An API route → declare it in api-registry.ts"). A row
 * describes the route; it never grants or removes access — the route file does that.
 */

export type ApiMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ApiAuth = "api-key" | "session" | "session-optional" | "admin";
export type ApiCategory =
  | "download"
  | "usage"
  | "account"
  | "feed"
  | "devices"
  | "sessions"
  | "security"
  | "subscriptions"
  | "messaging"
  | "payments";

export interface ApiEndpoint {
  method: ApiMethod;
  /** Route path under the app, e.g. "/api/v1/analyze". `[id]` denotes a param. */
  path: string;
  auth: ApiAuth;
  category: ApiCategory;
  description: string;
}

export const API_ENDPOINTS: ApiEndpoint[] = [
  /* ── developer API (API key) ── */
  { method: "POST", path: "/api/v1/analyze", auth: "api-key", category: "download", description: "Media metadata for a URL (no direct links)." },
  { method: "POST", path: "/api/v1/download", auth: "api-key", category: "download", description: "Resolve a downloadable link for a URL." },
  { method: "GET", path: "/api/downloads/stats", auth: "session-optional", category: "download", description: "The download count beside the paste box and its sheet: total, last 24 h / 7 d / 30 d, top platforms, last 24 h by hour (files, not links). The same for everyone, never cached (fresh on every page open)." },
  { method: "POST", path: "/api/ops/worker-down", auth: "session-optional", category: "download", description: "A browser could not reach the download server (Railway): the site checks the server itself and, when it does not answer, emails the admin at once (one email per 10 minutes)." },
  { method: "GET", path: "/api/vault", auth: "session", category: "download", description: "A member's kept copy of one download (lib/vault/vault.ts): a 10-minute private link to their own vault file, or 404 when none was kept. History asks before the original link, so expired stories still play and save." },
  { method: "DELETE", path: "/api/vault", auth: "session", category: "download", description: "A member's Remove / Clear history also deletes their kept copies: some downloads by url+formatId+kind, or all of them. Never a Private History copy." },
  { method: "GET", path: "/api/history/private", auth: "session", category: "security", description: "Private History state (0354): PIN set, locked until, unlocked, timeout. Locked = titles and kinds only, never a URL or thumbnail. Never the hash." },
  { method: "POST", path: "/api/history/private", auth: "session", category: "security", description: "Private History actions: set/change/reset PIN, unlock, lock, timeout, move to Private, return to History, delete, a short private link. Item actions need a live unlock session (httpOnly cookie)." },
  { method: "GET", path: "/api/v1/usage", auth: "api-key", category: "usage", description: "Your API usage and remaining quota." },

  /* ── app API (session) ── */
  { method: "GET", path: "/api/v1/app/me", auth: "session", category: "account", description: "Signed-in identity + entitlements (logged-out shell for anon)." },
  { method: "GET", path: "/api/v1/app/feed", auth: "session", category: "feed", description: "A page of the user's home feed." },

  { method: "GET", path: "/api/v1/app/sessions", auth: "session", category: "sessions", description: "List active sessions." },
  { method: "DELETE", path: "/api/v1/app/sessions", auth: "session", category: "sessions", description: "Revoke all other sessions." },
  { method: "DELETE", path: "/api/v1/app/sessions/[id]", auth: "session", category: "sessions", description: "Revoke one session." },

  { method: "PATCH", path: "/api/v1/app/devices/[id]", auth: "session", category: "devices", description: "Rename or trust a device." },
  { method: "DELETE", path: "/api/v1/app/devices/[id]", auth: "session", category: "devices", description: "Remove a device." },

  { method: "GET", path: "/api/v1/app/security/settings", auth: "session", category: "security", description: "Read account security settings." },
  { method: "PATCH", path: "/api/v1/app/security/settings", auth: "session", category: "security", description: "Update account security settings." },
  { method: "GET", path: "/api/v1/app/security/audit-log", auth: "session", category: "security", description: "The account's security audit log." },
  { method: "POST", path: "/api/v1/app/security/password", auth: "session", category: "security", description: "Set or change the password; a session that signed in with a password must include the emailed code." },
  { method: "POST", path: "/api/v1/app/security/password/code", auth: "session", category: "security", description: "Email the member a 6-digit code (10 minutes) for changing their password." },
  { method: "POST", path: "/api/v1/app/security/password-changed", auth: "session", category: "security", description: "Record a password change." },
  { method: "POST", path: "/api/v1/app/security/mfa-event", auth: "session", category: "security", description: "Record an MFA enrolment/removal event." },
  { method: "POST", path: "/api/v1/app/security/mfa/unenroll", auth: "session", category: "security", description: "Disable multi-factor auth." },
  { method: "GET", path: "/api/v1/app/security/pin/status", auth: "session", category: "security", description: "Whether a security PIN is set." },
  { method: "POST", path: "/api/v1/app/security/pin", auth: "session", category: "security", description: "Set or change the security PIN." },
  { method: "POST", path: "/api/v1/app/security/pin/verify", auth: "session", category: "security", description: "Verify the PIN (step-up)." },
  { method: "GET", path: "/api/v1/app/security/recovery-codes", auth: "session", category: "security", description: "Recovery-code status." },
  { method: "POST", path: "/api/v1/app/security/recovery-codes/generate", auth: "session", category: "security", description: "Generate a fresh set of recovery codes." },
  { method: "POST", path: "/api/v1/app/security/recovery-codes/redeem", auth: "session", category: "security", description: "Redeem a recovery code." },
  { method: "GET", path: "/api/v1/app/security/passkeys", auth: "session", category: "security", description: "List registered passkeys." },
  { method: "PATCH", path: "/api/v1/app/security/passkeys/[id]", auth: "session", category: "security", description: "Rename a passkey." },
  { method: "DELETE", path: "/api/v1/app/security/passkeys/[id]", auth: "session", category: "security", description: "Remove a passkey." },
  { method: "POST", path: "/api/v1/app/security/passkeys/register/options", auth: "session", category: "security", description: "Begin passkey registration (WebAuthn options)." },
  { method: "POST", path: "/api/v1/app/security/passkeys/register/verify", auth: "session", category: "security", description: "Complete passkey registration." },
  { method: "POST", path: "/api/v1/app/security/passkeys/stepup/options", auth: "session", category: "security", description: "Begin a passkey step-up challenge." },
  { method: "POST", path: "/api/v1/app/security/passkeys/stepup/verify", auth: "session", category: "security", description: "Complete a passkey step-up challenge." },

  /* ── Messaging ── */
  { method: "POST", path: "/api/messages/[id]/typing", auth: "session", category: "messaging", description: "\"… is typing\" push for a direct chat whose other member's app is closed: at most once per 5 minutes per sender, blocks/mute/Ghost Mode re-checked." },
  { method: "GET", path: "/api/v1/app/profile", auth: "session", category: "account", description: "The signed-in member's own profile for the native app: the website hero's fields and figures, plus their daily streak and the first 24 posts and saved posts." },
  { method: "GET", path: "/api/search", auth: "session-optional", category: "feed", description: "Search people, posts, sounds, tags and places (?q=&type=). Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/friends", auth: "session", category: "account", description: "The member's friends, incoming and outgoing friend requests and friends' recent activity. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/friends/[id]", auth: "session", category: "account", description: "Send, accept, decline or ignore a friend request (rate-limited, blocks and anti-spam enforced). Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/friends/[id]", auth: "session", category: "account", description: "Cancel a pending friend request, or unfriend. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/people/suggestions", auth: "session", category: "account", description: "People you may know, with the reason each is suggested (never a private connection). Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/explore", auth: "session-optional", category: "feed", description: "Explore's trending or recent posts, optionally by category. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/posts/[id]/feed-item", auth: "session-optional", category: "feed", description: "One post in the feed's FeedItem shape, for viewers opened from a grid; visibility as the post page. The native apps never get a sensitive post. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/posts/[id]/comments", auth: "session-optional", category: "feed", description: "A post's comments, threaded, plus whether the viewer may comment. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/posts/[id]/comments", auth: "session", category: "feed", description: "Comment or reply on a post under the member's own RLS (gates, keyword filter, spam check, rate limit). Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/v1/app/config", auth: "session-optional", category: "account", description: "The native app's admin-controlled switches: mediaSaving (flag app-media-saving, OFF by default)." },
  { method: "POST", path: "/api/v1/app/media", auth: "session", category: "download", description: "Preview a pasted link for the native app's Scan & Rewatch: title, thumbnail, formats (no CDN addresses). 403 with the app's sentence while app-media-saving is OFF. Bearer." },
  { method: "GET", path: "/api/v1/app/media/file", auth: "session", category: "download", description: "Stream one saved file to the native app, charged to the member's daily download limit like the website. 403 while app-media-saving is OFF. Bearer." },
  { method: "PATCH", path: "/api/profile", auth: "session", category: "account", description: "Update the signed-in member's profile (name, bio, website, handle and the website editor's other fields) under their own RLS. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages", auth: "session", category: "messaging", description: "The viewer's inbox (conversations, unread counts, typing setting); ?ids= patches a few rows, ?requests=1 the incoming friend requests. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages", auth: "session", category: "messaging", description: "Send a message (text, attachments from our own storage, or a small structured card); deduped on clientId. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages/[id]", auth: "session", category: "messaging", description: "One thread for a member (marks it read unless ?peek=1); ?since= returns only what changed. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/posts/[id]/react", auth: "session", category: "feed", description: "Like or save a post (optional Wow flavour), under the member's own RLS. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/posts/[id]/react", auth: "session", category: "feed", description: "Remove a like or save, under the member's own RLS. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/conversations/[id]/media", auth: "session", category: "messaging", description: "A chat's Media, links & files (?tab=media|links|files&before=): active members only, newest first, deleted messages excluded, never a Secret Chat's links." },
  { method: "POST", path: "/api/conversations/direct", auth: "session", category: "messaging", description: "Open or create the direct chat with one person (every canMessage rule applies) and return its id; the app's counterpart of the /messages/new/[id] redirect. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/conversations", auth: "session", category: "messaging", description: "Create a group chat with a title and members. Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/conversations/[id]", auth: "session", category: "messaging", description: "Change a group's title, picture, send rules, disappearing timer, theme or wallpaper (owner/admin rules on the server). Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/conversations/[id]/me", auth: "session", category: "messaging", description: "Mute, pin, archive or hide a chat for yourself. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/conversations/[id]/members", auth: "session", category: "messaging", description: "A group's members and their roles (members only). Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/conversations/[id]/members", auth: "session", category: "messaging", description: "Add people to a group. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/conversations/[id]/members/[userId]", auth: "session", category: "messaging", description: "Leave a group (yourself) or remove a member (owner/admin). Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/conversations/[id]/members/[userId]", auth: "session", category: "messaging", description: "Change a member's role or hand over ownership. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/conversations/[id]/story", auth: "session", category: "messaging", description: "A chat partner's live story state for the chat header. Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/messages/msg/[id]", auth: "session", category: "messaging", description: "Edit your own message. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/messages/msg/[id]", auth: "session", category: "messaging", description: "Unsend (soft-delete) your own message. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/msg/[id]/reactions", auth: "session", category: "messaging", description: "React to a message with an emoji (one per member; a new one replaces it). Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/messages/msg/[id]/reactions", auth: "session", category: "messaging", description: "Remove your reaction from a message. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages/msg/[id]/reactions", auth: "session", category: "messaging", description: "Who reacted to a message, and with what (members only). Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/msg/[id]/pin", auth: "session", category: "messaging", description: "Pin a message in its chat. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/messages/msg/[id]/pin", auth: "session", category: "messaging", description: "Unpin a message. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/msg/[id]/star", auth: "session", category: "messaging", description: "Star a message for yourself. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/messages/msg/[id]/star", auth: "session", category: "messaging", description: "Unstar a message. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/msg/[id]/forward", auth: "session", category: "messaging", description: "Forward a message to up to 20 chats. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages/starred", auth: "session", category: "messaging", description: "Every message you starred, newest first. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages/search", auth: "session", category: "messaging", description: "Search your messages (?q=, optionally ?conversationId=). Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/polls", auth: "session", category: "messaging", description: "Create a poll in a chat (2\u20136 options). Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/messages/polls/[id]", auth: "session", category: "messaging", description: "A poll's question, options, live tally and your own vote (members only). Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/messages/polls/[id]/vote", auth: "session", category: "messaging", description: "Vote in a poll (changing your vote replaces it). Cookie on web, Bearer in the native app." },

  { method: "GET", path: "/api/privacy", auth: "session", category: "account", description: "Your privacy settings; ?all=1 returns every setting with defaults (the native app's Privacy screen). Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/privacy", auth: "session", category: "account", description: "Save privacy settings: who sees your activity, who can message, comment, mention, follow or friend you, receipts, typing, last seen. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/notification-settings", auth: "session", category: "account", description: "Your notification settings: master, push, in-app, per-category, quiet hours, previews. Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/notification-settings", auth: "session", category: "account", description: "Save notification settings. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/presence-status", auth: "session", category: "account", description: "Online status for you and the people you ask about (?ids=). Cookie on web, Bearer in the native app." },
  { method: "PATCH", path: "/api/presence-status", auth: "session", category: "account", description: "Set your online status (available, away, busy, do not disturb, invisible) and its custom text. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/profile/location", auth: "session", category: "account", description: "Your country, city and who can see them. Cookie on web, Bearer in the native app." },
  { method: "PUT", path: "/api/profile/location", auth: "session", category: "account", description: "Set or clear your country and city, and who can see them. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/account/delete", auth: "session", category: "account", description: "Whether account deletion is requested, and when it purges. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/account/delete", auth: "session", category: "account", description: "Request account deletion after a grace period; refused while money is still held or in flight. Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/account/delete", auth: "session", category: "account", description: "Cancel a pending account deletion. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/account/export", auth: "session", category: "account", description: "Download a copy of your data. Cookie on web, Bearer in the native app." },
  { method: "GET", path: "/api/block/[id]", auth: "session", category: "account", description: "Whether you block or restrict someone. Cookie on web, Bearer in the native app." },
  { method: "POST", path: "/api/block/[id]", auth: "session", category: "account", description: "Block or restrict someone (optionally for some hours, or only some interactions). Cookie on web, Bearer in the native app." },
  { method: "DELETE", path: "/api/block/[id]", auth: "session", category: "account", description: "Unblock or lift a restriction. Cookie on web, Bearer in the native app." },

  /* ── Frenz Exclusive / SUB (session; money and access are decided on the server) ── */
  { method: "GET", path: "/api/sub/feed", auth: "session", category: "subscriptions", description: "The Exclusive feed: posts from creators the viewer subscribes to (keyset-paged) and locked previews to discover." },
  { method: "POST", path: "/api/sub/feed/previews", auth: "session", category: "subscriptions", description: "Fresh five-minute preview links for feed tiles whose links expired; access re-checked, unseen posts left out." },
  { method: "POST", path: "/api/sub/checkout", auth: "session", category: "subscriptions", description: "Open (or reuse) a checkout for a creator subscription: 1, 3, 6 or 12 months prepaid, optionally a promotion (0277). The browser names the option; price and fee are the server's." },
  { method: "POST", path: "/api/sub/wallet-pay", auth: "session", category: "payments", description: "Subscribe to a creator's Exclusive with Frenz Coin (0320): the server's price + fee, AVAILABLE coins only, access granted in the same database transaction; optionally switches renew-from-wallet on." },
  { method: "POST", path: "/api/sub/auto-renew", auth: "session", category: "payments", description: "The member's 'renew from my wallet' switch for one creator (0320). The 10-minute sweep renews in the last day of access; a short wallet is told once per period by push and email. Moves no money." },
  { method: "POST", path: "/api/ai/balance/wallet-pay", auth: "session", category: "payments", description: "AI credits paid from the Frenz Coin wallet (0347, the Rest-of-the-world rail): the pack's US-dollar price, AVAILABLE coins only, an idempotency key per tap; the coins and what they bought are one transaction, the credits follow idempotently." },
  { method: "POST", path: "/api/verification/paid/wallet", auth: "session", category: "payments", description: "The paid blue tick from the Frenz Coin wallet (0347): the admin's price, the purchase row first, the coins under its reference, then the same grant a card payment uses." },
  { method: "POST", path: "/api/plans/wallet-pay", auth: "session", category: "payments", description: "One period of AI Pro / AI Max or Pro / Business paid with Frenz Coin (0321): the plan's own US-dollar price, AVAILABLE coins only, the debit and the plan in one transaction; never beside a card plan that still renews." },
  { method: "GET", path: "/api/plans/auto-renew", auth: "session", category: "payments", description: "The member's 'renew from my wallet' switches for their AI plan and their site plan (0321)." },
  { method: "POST", path: "/api/plans/auto-renew", auth: "session", category: "payments", description: "Set one 'renew from my wallet' switch for a plan (0321). The 10-minute sweep renews in the plan's last day; a short wallet is told once per period. Moves no money." },
  { method: "GET", path: "/api/sub/promotions", auth: "session", category: "subscriptions", description: "The signed-in creator's own Exclusive promotions with status and redemption counts (0277)." },
  { method: "POST", path: "/api/sub/promotions", auth: "session", category: "subscriptions", description: "Create, edit, pause or resume the creator's own promotion; used promotions keep their price, durations and start (0277)." },
  { method: "GET", path: "/api/sub/earnings", auth: "session", category: "subscriptions", description: "The signed-in creator's SUB balance, ledger and withdrawals." },
  { method: "GET", path: "/api/sub/notify", auth: "session-optional", category: "subscriptions", description: "How the viewer hears about a creator's new exclusive posts (off for signed-out)." },
  { method: "PUT", path: "/api/sub/notify", auth: "session", category: "subscriptions", description: "Set push / email / both / off for one creator's new exclusive posts." },
  { method: "GET", path: "/api/sub/payout-account", auth: "session", category: "subscriptions", description: "The creator's saved payout bank (masked)." },
  { method: "POST", path: "/api/sub/payout-account", auth: "session", category: "subscriptions", description: "Save or change the payout bank (Paystack names the holder) and the auto-withdraw switch." },
  { method: "DELETE", path: "/api/sub/payout-account", auth: "session", category: "subscriptions", description: "Remove the saved payout bank." },
  { method: "POST", path: "/api/sub/withdraw", auth: "session", category: "subscriptions", description: "Withdraw SUB earnings (minimum, fee and one-open rule enforced in SQL)." },
  { method: "GET", path: "/api/sub/subscriptions", auth: "session", category: "subscriptions", description: "The member's own paid subscriptions: state, access until, and renew / cancel / resume." },
  { method: "POST", path: "/api/sub/subscriptions", auth: "session", category: "subscriptions", description: "Cancel at the end of the paid period, or take that back. Never changes access or money." },
  { method: "GET", path: "/api/sub/transactions", auth: "session", category: "subscriptions", description: "The member's own subscription payments, keyset-paged, with the server's statuses." },
  { method: "GET", path: "/api/sub/earnings/overview", auth: "session", category: "subscriptions", description: "The creator's own balances (sub_balances) and 7/30/90-day analytics aggregated in the database (0252)." },
  { method: "GET", path: "/api/sub/earnings/ledger", auth: "session", category: "subscriptions", description: "The creator's own ledger, keyset-paged, filtered by type and UTC date range." },
  { method: "POST", path: "/api/admin/sub/blur-clips", auth: "admin", category: "subscriptions", description: "Start the worker's blurred-clip job and report each link of the chain (address, secret, storage, private bucket, ffmpeg, last run), stopping at the first broken one." },
  { method: "POST", path: "/api/admin/hero-videos", auth: "admin", category: "usage", description: "A signed upload link for a hero video or poster — Cloudflare R2 first, Supabase Storage (post-media/hero-videos/) when R2 refuses or is not configured." },
  { method: "POST", path: "/api/admin/hero-videos/convert", auth: "admin", category: "usage", description: "Hand an uploaded hero-video original (an iPhone's MOV/HEVC, under hero-videos/src/) to the worker to convert to H.264 MP4 + poster; answers a job id." },
  { method: "GET", path: "/api/admin/hero-videos/convert", auth: "admin", category: "usage", description: "A hero-video conversion's state (queued / converting / done with the video, poster, size and length / failed with the reason)." },
  { method: "GET", path: "/api/admin/site-comparison", auth: "admin", category: "usage", description: "frenzsave.com vs download.frenzsave.com (and ad.frenzsave.com visits): completed downloads, visitors and page views over the last 1, 6, 12 and 24 hours, from each site's recorded page paths." },
  { method: "GET", path: "/api/admin/monthly-users", auth: "admin", category: "usage", description: "The number behind \"Over ___ users monthly\" on ad.frenzsave.com (0 = the line is hidden)." },
  { method: "PUT", path: "/api/admin/monthly-users", auth: "admin", category: "usage", description: "Save the monthly-users number shown on ad.frenzsave.com; audited, and the ad site's home is revalidated." },
  { method: "PUT", path: "/api/admin/hero-videos", auth: "admin", category: "usage", description: "Save the two hero videos and the on/off switch: every link is probed (a real video or image, byte ranges, not a web page), audited, and the static pages are revalidated." },
  { method: "GET", path: "/api/admin/rewards/affiliates", auth: "admin", category: "payments", description: "Every affiliate account with its rate and the commissions paid so far (owner, 2026-10-30: only approved affiliates cash out AI credits)." },
  { method: "POST", path: "/api/admin/rewards/affiliates", auth: "admin", category: "payments", description: "Approve a member (by @handle) as an affiliate at a rate, change the rate, or revoke. Approval also approves their reward profile (0278's withdrawal check)." },
  // 0317/0318: the Exclusive affiliate programme (separate from the AI affiliates above)
  { method: "GET", path: "/api/exclusive-affiliate", auth: "session", category: "subscriptions", description: "The signed-in member's Exclusive affiliate status, terms, permanent link and figures (matured commissions are released first)." },
  { method: "POST", path: "/api/exclusive-affiliate", auth: "session", category: "subscriptions", description: "Apply to the Exclusive affiliate programme (anyone; an admin approves). One application per member; a rejected member may re-apply." },
  { method: "GET", path: "/api/exclusive-affiliate/history", auth: "session", category: "subscriptions", description: "The signed-in affiliate's own commissions, newest first, keyset-paged. Names the creator, never the subscriber." },
  { method: "POST", path: "/api/exclusive-affiliate/link", auth: "session", category: "subscriptions", description: "A referral link for another creator's Exclusive — approved affiliates only, creators who opted in only." },
  { method: "GET", path: "/api/exclusive-affiliate/opt-in", auth: "session", category: "subscriptions", description: "Whether the signed-in creator lets approved affiliates promote their Exclusive." },
  { method: "POST", path: "/api/exclusive-affiliate/opt-in", auth: "session", category: "subscriptions", description: "Turn affiliate promotion of the signed-in creator's Exclusive on or off. Their earnings are unchanged either way." },
  { method: "GET", path: "/api/admin/exclusive-affiliates", auth: "admin", category: "subscriptions", description: "Exclusive affiliate applications and affiliates by status or @handle (pending first) with programme analytics and ranking." },
  { method: "POST", path: "/api/admin/exclusive-affiliates", auth: "admin", category: "subscriptions", description: "Approve (issues the permanent code), reject, suspend or reactivate an Exclusive affiliate, with a reason and note. Audited; the member is emailed." },
  { method: "GET", path: "/api/admin/exclusive-affiliates/[userId]", auth: "admin", category: "subscriptions", description: "One Exclusive affiliate: figures and the last 50 commissions with review flags." },
  { method: "POST", path: "/api/admin/exclusive-affiliates/[userId]", auth: "admin", category: "subscriptions", description: "Set one affiliate's own rate, basis and fixed amount (null = default). A money action: fresh password, audited." },
  { method: "POST", path: "/api/admin/exclusive-affiliates/commissions", auth: "admin", category: "subscriptions", description: "Cancel, reverse or clear the review hold on one Exclusive affiliate commission. A money action: fresh password, audited." },
  { method: "GET", path: "/api/admin/memberships/summary", auth: "admin", category: "subscriptions", description: "Exclusive subscription overview for a 7/30/90-day period (database aggregates; currencies kept apart)." },
  { method: "GET", path: "/api/admin/memberships/search", auth: "admin", category: "subscriptions", description: "Bounded search of subscription purchases by creator, subscriber, reference part, status and date." },
  { method: "GET", path: "/api/admin/memberships/reviews", auth: "admin", category: "subscriptions", description: "Exclusive money reviews: refunds not applied automatically (partial or other currency) and disputed purchases." },
  { method: "POST", path: "/api/admin/memberships/reviews", auth: "admin", category: "subscriptions", description: "Mark a refund review as looked at (no money moves), or restore a dispute the platform won (0254, once)." },
  { method: "GET", path: "/api/admin/memberships/promotions", auth: "admin", category: "subscriptions", description: "One creator's bundle prices, promotions with redemptions, and the verified purchases that used them (0277)." },
  { method: "POST", path: "/api/admin/memberships/promotions", auth: "admin", category: "subscriptions", description: "Pause a creator's promotion (moderation; only the team lifts it). Audited with the admin's id and reason." },
  { method: "GET", path: "/api/admin/memberships/moderation", auth: "admin", category: "subscriptions", description: "Exclusive moderation by state (open, removed, restored, dismissed), paged." },
  { method: "GET", path: "/api/sub/favourites", auth: "session", category: "subscriptions", description: "The member's own favourite creators (a favourite_creators circle), paged; public profile facts only." },
  { method: "POST", path: "/api/sub/favourites", auth: "session", category: "subscriptions", description: "Add or remove a favourite creator (idempotent). Grants no access; never touches a subscription." },
  { method: "GET", path: "/api/sub/announcements", auth: "session-optional", category: "subscriptions", description: "A creator's subscriber announcements: the creator, or an active subscriber right now; anyone else gets access:false." },
  { method: "POST", path: "/api/sub/announcements", auth: "session", category: "subscriptions", description: "Publish to YOUR subscribers (idempotency key). Fan-out is queued in bounded pages." },
  { method: "DELETE", path: "/api/sub/announcements", auth: "session", category: "subscriptions", description: "Delete one of your announcements (kept for audit, fan-out stopped)." },
  // Part 11 (0253): optional-email unsubscribe. No session — the unguessable token in the link is the authority, and it can only switch optional email OFF.
  { method: "POST", path: "/api/admin/auth/password-code", auth: "admin", category: "account", description: "Email the signed-in admin a 6-digit code (10 minutes) for changing their password from the dashboard; counts on the login throttle." },
  { method: "POST", path: "/api/admin/auth/password-code/verify", auth: "admin", category: "account", description: "Check the emailed code and set the new admin password; signs out other sessions and counts as re-authenticated." },
  { method: "DELETE", path: "/api/admin/users/age", auth: "admin", category: "account", description: "Clear a member's age answer so they answer again (audited). An admin can never set one." },
  { method: "GET", path: "/api/age", auth: "session-optional", category: "account", description: "The member age check: adult, minor (with the day they may answer again) or none. Never the date of birth." },
  { method: "POST", path: "/api/age", auth: "session", category: "account", description: "Answer the age check (date of birth + 18+ confirmation). The server decides and keeps only the outcome." },
  { method: "GET", path: "/api/share-card", auth: "session-optional", category: "feed", description: "2026-10-30: the link preview of an app-only address for a chat app's preview fetcher (middleware rewrite) — a profile's or public sound's title, description and picture, else the site's card. Never the page." },
  { method: "GET", path: "/api/email/unsubscribe", auth: "session-optional", category: "account", description: "Opens the unsubscribe confirmation. Changes nothing (link scanners open links)." },
  { method: "POST", path: "/api/email/unsubscribe", auth: "session-optional", category: "account", description: "Turn optional email off for the token's member: the page's button, or a mail client's RFC 8058 one-click. Idempotent. With s=marketing (Phase 3): product updates only." },
  // Phase 3 (2026-11-03): an engagement email's tracked link. No session — an HMAC-signed send id is the authority; it only stamps that send's clicked_at and redirects to the in-app page the SERVER derives for it.
  { method: "GET", path: "/api/n/[token]", auth: "session-optional", category: "account", description: "Engagement email click: verify the signed send id, stamp clicked_at once, 302 to the in-app page the server derives (never a URL from the request)." },
  // Phase 4 (2026-11-03): the Admin Campaign Control Centre — drafts, explicit activation, estimate, preview, own-device test, analytics, review
  { method: "GET", path: "/api/admin/notification-campaigns", auth: "admin", category: "account", description: "Every engagement campaign (admin-created and built-in) with its derived status, plus the types, audiences and activation rules the editor shows." },
  { method: "POST", path: "/api/admin/notification-campaigns", auth: "admin", category: "account", description: "Create a campaign as a DRAFT. Server-validated, audited; never active on creation." },
  { method: "PATCH", path: "/api/admin/notification-campaigns/[key]", auth: "admin", category: "account", description: "Edit a draft, compare-and-set against the version the admin opened. Built-in copy is reviewed code and cannot be edited." },
  { method: "POST", path: "/api/admin/notification-campaigns/[key]", auth: "admin", category: "account", description: "Activate (explicit confirmation after the rules and legal warning), pause, resume or archive. Compare-and-set, audited." },
  { method: "POST", path: "/api/admin/notification-campaigns/stop-all", auth: "admin", category: "account", description: "Pause every active push and email campaign at once (the chat reminder included). Audited; each can be resumed on its own." },
  { method: "POST", path: "/api/admin/notification-campaigns/estimate", auth: "admin", category: "account", description: "Audience estimate for a saved or unsaved campaign. Reads only: no send, no ledger write. Counts, never who." },
  { method: "POST", path: "/api/admin/chat-layout", auth: "admin", category: "account", description: "An admin phone reports the chat screen layout by itself when the header lands under the clock. Kept in settings (last 20). Measure-only." },
  { method: "POST", path: "/api/admin/notification-campaigns/image", auth: "admin", category: "account", description: "Upload the campaign email picture from the device. Re-encoded (EXIF stripped) to a 760 px JPEG in the public R2 bucket; returns its URL." },
  { method: "POST", path: "/api/admin/notification-campaigns/preview", auth: "admin", category: "account", description: "The push and the email rendered exactly as a member gets them, not sent." },
  { method: "POST", path: "/api/admin/notification-campaigns/test", auth: "admin", category: "account", description: "Send a campaign to the admin's OWN verified email or own devices only. Rate-limited, audited, not in the ledger or analytics." },
  { method: "GET", path: "/api/admin/email/send", auth: "admin", category: "account", description: "How many members have an email on file, for the instant-email composer." },
  { method: "POST", path: "/api/admin/email/send", auth: "admin", category: "account", description: "The admin's instant email: all members, picked members or one member/address, from any @frenzsave.com sender, sent now in Resend batches. Skips members who turned optional email off; audited first; idempotent per composed email." },
  { method: "GET", path: "/api/admin/notification-campaigns/report", auth: "admin", category: "account", description: "Delivery, skips, failures, retries and clicks per campaign and channel from the ledger. Aggregates only, partial-data flag." },
  { method: "GET", path: "/api/admin/notification-campaigns/deliveries", auth: "admin", category: "account", description: "Sends waiting for a human: unverified ones, and ones proven not delivered with their retries used up. No member ids." },
  { method: "POST", path: "/api/admin/notification-campaigns/deliveries", auth: "admin", category: "account", description: "Mark an unverified send reviewed with a note, or allow one more attempt for a send proven not delivered. Audited." },
  { method: "GET", path: "/api/members/subscribers", auth: "session", category: "subscriptions", description: "The signed-in creator's own paid subscribers, paged. No amounts or payment details." },
  { method: "POST", path: "/api/sub/preview-events", auth: "session", category: "subscriptions", description: "Creator analytics funnel (0297): an exclusive post's locked preview seen, or Subscribe tapped on it — signed-in visitors, once per post, kind and day; never the creator's own posts." },
  { method: "GET", path: "/api/creator-analytics/[section]", auth: "session", category: "account", description: "The rebuilt Creator analytics, one section per call (overview, social, views, audience, exclusive, gifting, posts, post, ai, feature). Business plan; always the session's own creator; measured figures only (lib/creator-analytics)." },
  { method: "GET", path: "/api/sub/posts", auth: "session-optional", category: "subscriptions", description: "A creator's exclusive gallery: covers and counts for everyone, content only with access." },
  { method: "POST", path: "/api/sub/posts", auth: "session", category: "subscriptions", description: "Publish an exclusive post from files in the creator's own private folder." },
  { method: "POST", path: "/api/sub/posts/upload", auth: "session", category: "subscriptions", description: "A five-minute upload link into the creator's own private-bucket folder." },
  { method: "POST", path: "/api/sub/posts/upload/multipart", auth: "session", category: "subscriptions", description: "A big exclusive video in pieces (up to 4 GB): start (signed links per piece, own private folder), complete (from storage's own piece list) or abort." },
  { method: "GET", path: "/api/sub/posts/blur-clips", auth: "session", category: "subscriptions", description: "0306: up to two of the creator's older locked videos without a blurred clip, each with a five-minute link to their own private file." },
  { method: "POST", path: "/api/sub/posts/blur-clips", auth: "session", category: "subscriptions", description: "0306: store the 24 px blurred clip the creator's browser made for one of their own videos (our public media host only)." },
  { method: "GET", path: "/api/sub/posts/[id]", auth: "session", category: "subscriptions", description: "Open one exclusive post: access re-checked, then five-minute media links." },
  { method: "GET", path: "/api/sub/posts/[id]/preview", auth: "session", category: "subscriptions", description: "0305: an exclusive post's public face for a chat card — whether this viewer has access, the creator, counts, cover and the blurred still and clip. Never the file or caption; a hidden post is a 404." },
  { method: "PATCH", path: "/api/sub/posts/[id]", auth: "session", category: "subscriptions", description: "The creator edits their own post: a missing preview, the caption, who sees it exists, or Mature (18+)." },
  { method: "DELETE", path: "/api/sub/posts/[id]", auth: "session", category: "subscriptions", description: "The creator deletes their own post and its private files (not while taken down)." },
  { method: "GET", path: "/api/sub/posts/[id]/like", auth: "session", category: "subscriptions", description: "Likes, comment count and whether I liked it (subscribers and the creator)." },
  { method: "POST", path: "/api/sub/posts/[id]/like", auth: "session", category: "subscriptions", description: "Like or unlike an exclusive post (subscribers and the creator)." },
  { method: "GET", path: "/api/sub/posts/[id]/comments", auth: "session", category: "subscriptions", description: "Comments on an exclusive post (subscribers and the creator)." },
  { method: "POST", path: "/api/sub/posts/[id]/comments", auth: "session", category: "subscriptions", description: "Comment on an exclusive post (subscribers and the creator)." },
  { method: "DELETE", path: "/api/sub/posts/[id]/comments", auth: "session", category: "subscriptions", description: "Delete your own comment, or any comment on your own post." },
  { method: "POST", path: "/api/sub/posts/[id]/capture", auth: "session", category: "subscriptions", description: "Report a screenshot shortcut seen while an exclusive post was open." },
  { method: "GET", path: "/api/admin/moderation/sub-review", auth: "admin", category: "subscriptions", description: "Admin review of a reported exclusive post or comment: five-minute links, audited." },
  { method: "POST", path: "/api/verification/paid", auth: "session", category: "account", description: "0268: open (or reuse) a Paystack checkout for the blue tick at the admin's price." },
  { method: "POST", path: "/api/verification/paid/confirm", auth: "session", category: "account", description: "0268: settle the member's own verification checkout from Paystack's verified charge (the return page)." },
  { method: "GET", path: "/api/admin/verification/paid-settings", auth: "admin", category: "account", description: "0268: the paid-verification switch, price and period." },
  { method: "POST", path: "/api/admin/verification/paid-settings", auth: "admin", category: "account", description: "0268: save the paid-verification switch, price and period (clamped)." },
  { method: "POST", path: "/api/admin/ratings/ban", auth: "admin", category: "security", description: "0267: ban the person behind an app rating — account (suspended, audited) and every device identifier the rating carried; the fetch route then refuses them." },
  { method: "DELETE", path: "/api/admin/ratings/ban", auth: "admin", category: "security", description: "0267: lift a rating ban (and the account suspension it made)." },
  { method: "GET", path: "/api/ads/referral", auth: "session", category: "payments", description: "0325: the member's link for businesses and its figures, for the ads page (moved from the Creator Lounge 2026-11-27); null while the programme is off." },
  { method: "GET", path: "/api/admin/person", auth: "admin", category: "security", description: "0329: one member or anonymous visitor — every device, address, network, location, visit length, page time and interactions, the timeline, and ban state." },
  { method: "POST", path: "/api/admin/person/ban", auth: "admin", category: "security", description: "0329: ban a member or anonymous visitor by every device, fingerprint and address-with-browser they used (and suspend the account); never an administrator." },
  { method: "DELETE", path: "/api/admin/person/ban", auth: "admin", category: "security", description: "0329: lift a person ban (and the account suspension it made)." },
  { method: "GET", path: "/api/admin/visitors", auth: "admin", category: "security", description: "0329: everyone active in the window, signed in or anonymous, with their newest address and network — Live activity's people list." },
  { method: "GET", path: "/api/auth/providers", auth: "session-optional", category: "account", description: "Which Continue-with buttons may show (Google always, X once Supabase can start it), for the in-place sign-up prompt; public, the check cached 5 minutes on the server." },
  // Flutterwave admin controls (Parts 2, 3.3, 5)
  { method: "GET", path: "/api/pricing", auth: "session-optional", category: "payments", description: "The Pro and Business display prices (Admin → Pricing) for upgrade prompts; public, edge-cached 5 minutes. Never a charged amount." },
  { method: "GET", path: "/api/admin/flutterwave", auth: "admin", category: "payments", description: "Flutterwave settings: masks and sources of the key and hash (never the secrets), the capability gate per purpose, plan ids, the webhook URL." },
  { method: "POST", path: "/api/admin/flutterwave", auth: "admin", category: "payments", description: "Save Flutterwave settings to the private 0272 table (fresh password). Secrets are write-only." },
  { method: "GET", path: "/api/admin/wallet/topup-reversals", auth: "admin", category: "payments", description: "Wallet top-up refunds and chargebacks (0278): held disputes, open shortfalls, recent reversals." },
  { method: "POST", path: "/api/admin/wallet/topup-reversals", auth: "admin", category: "payments", description: "Record a refund or chargeback confirmed in the provider's dashboard; the original charge is re-verified first. Fresh password." },
  { method: "POST", path: "/api/admin/wallet/topup-reversals/[id]", auth: "admin", category: "payments", description: "Record a held dispute's outcome (won restores, lost settles) or settle a shortfall. Once only, audited. Fresh password." },
  // Frenz Coin Part 4 (0280)
  { method: "GET", path: "/api/coin/wallet", auth: "session", category: "payments", description: "The member's Frenz Coin wallet: available, pending (on hold), held and total; deposits on hold with release times; what the wallet can do now." },
  { method: "GET", path: "/api/coin/history", auth: "session", category: "payments", description: "The member's Frenz Coin activity, newest first, keyset pages of 20 (50 at most). Coin rows only." },
  { method: "POST", path: "/api/coin/deposits", auth: "session", category: "payments", description: "Start a Frenz Coin deposit: Paystack first in Nigeria, Flutterwave elsewhere, the member may switch (0299). The attempt is recorded before the checkout. Credited only after verification, then held." },
  { method: "POST", path: "/api/coin/deposits/verify", auth: "session", category: "payments", description: "Back from the checkout: the provider that collected it (Flutterwave or Paystack) is asked about the member's own reference. A redirect is never proof of payment." },
  { method: "POST", path: "/api/coin/crypto-deposits", auth: "session", category: "payments", description: "Open a Frenz Coin deposit in a stablecoin (USDT / USDC, 0319): answers OUR address on the chosen network and the exact amount to send. Nothing is credited until an admin verifies the transaction." },
  { method: "GET", path: "/api/coin/crypto-deposits", auth: "session", category: "payments", description: "The member's own crypto deposit: the open one (address, amount, status), else the latest decided one." },
  { method: "POST", path: "/api/coin/crypto-deposits/tx", auth: "session", category: "payments", description: "The transaction hash for the member's own open crypto deposit, validated for its chain; a transaction already linked to a deposit is refused. Puts it in front of an admin." },
  { method: "POST", path: "/api/coin/crypto-withdrawals", auth: "session", category: "payments", description: "Withdraw Frenz Coins to a stablecoin address (USDT / USDC): the same PIN, fee, limits and hold as a bank withdrawal; only a network the admin switched on and an address valid on it. Sent by hand by an admin; 1 FC = 1 coin, no rate." },
  // Frenz Coin Part 5 — the wallet UI's review step
  { method: "GET", path: "/api/coin/quote", auth: "session", category: "payments", description: "Price a Frenz Coin transfer (fee on top) or withdrawal (the admin's fee from the gross, plus the naira rate and payout: exact for a fixed rate, an estimate for the market rate) for one amount, with the server's current audited rules. A preview: the database prices it again when it runs." },
  { method: "GET", path: "/api/coin/preferences", auth: "session", category: "payments", description: "The member's own wallet preferences: push alerts for money in, money out and withdrawal updates, and hide the balance by default." },
  { method: "PATCH", path: "/api/coin/preferences", auth: "session", category: "payments", description: "Change the member's own wallet preferences (four booleans, nothing else). Receipts and activity are always kept; security alerts are always on." },
  { method: "GET", path: "/api/coin/saved-banks", auth: "session", category: "payments", description: "The member's saved Nigerian bank accounts for a coin withdrawal (their SUB payout account and earlier withdrawals): bank, holder name, last four digits only." },
  // Frenz Coin closeout (0283)
  { method: "GET", path: "/api/coin/withdrawals", auth: "session", category: "payments", description: "The member’s own Frenz Coin withdrawals: status, gross / fee / net, the recorded naira payout, the bank by name and last four digits." },
  { method: "POST", path: "/api/coin/withdrawals", auth: "session", category: "payments", description: "Withdraw Frenz Coins to a Nigerian bank (typed, or one of the member's saved accounts by id): confirmed email, bank-named account holder, the transaction PIN; held with the admin's fee from the gross. An admin pays." },
  { method: "GET", path: "/api/admin/wallet/coin-fund", auth: "admin", category: "payments", description: "0301: who a 10-digit wallet number belongs to, and the recent manual Frenz Coin fundings. Unlocked dashboard only." },
  { method: "POST", path: "/api/admin/wallet/coin-fund", auth: "admin", category: "payments", description: "0301: manually fund a wallet with Frenz Coins — unlocked dashboard, fresh password, the admin PIN for this funding; capped, once per key, append-only, audited." },
  { method: "GET", path: "/api/admin/wallet/coin-deduct", auth: "admin", category: "payments", description: "0324: find a member by username or 10-digit wallet number: their name, wallet number and what it holds, and the recent manual Frenz Coin deductions. Unlocked dashboard only." },
  { method: "POST", path: "/api/admin/wallet/coin-deduct", auth: "admin", category: "payments", description: "0324: manually deduct available Frenz Coins from a wallet — unlocked dashboard, fresh password, the admin PIN for this deduction; capped, once per key, append-only, audited." },
  { method: "GET", path: "/api/admin/ads/growth", auth: "admin", category: "payments", description: "0325: trial credit and creator commission settings, case studies, house ad counts and trial counts." },
  { method: "PATCH", path: "/api/admin/ads/growth", auth: "admin", category: "payments", description: "0325: change the trial credit or the creator commission. Regenerates the ad site (ad.frenzsave.com)." },
  { method: "POST", path: "/api/admin/ads/growth", auth: "admin", category: "payments", description: "0325: create or update a case study. Regenerates the ad site (ad.frenzsave.com)." },
  { method: "DELETE", path: "/api/admin/ads/growth", auth: "admin", category: "payments", description: "0325: remove a case study. Regenerates the ad site (ad.frenzsave.com)." },
  { method: "GET", path: "/api/admin/ads/enquiries", auth: "admin", category: "payments", description: "0340: the applications and business enquiries sent from ad.frenzsave.com, filtered by status and type, with counts by status." },
  { method: "PATCH", path: "/api/admin/ads/enquiries", auth: "admin", category: "payments", description: "0340: move an ad enquiry to another status, or save the team's note on it." },
  { method: "POST", path: "/api/ads-site/enquiry", auth: "session-optional", category: "payments", description: "0340: a managed-campaign application or business enquiry from ad.frenzsave.com — validated, honeypot and fill-time checked, 5 an hour per connection." },
  { method: "GET", path: "/api/admin/ads/studio", auth: "admin", category: "payments", description: "0337: the Apps Studio slot — spots taken of its capacity, its prices per campaign length, and the discount on All slots while it is full." },
  { method: "PATCH", path: "/api/admin/bachs-card-usd", auth: "admin", category: "payments", description: "Show or hide Pay by card in USD on the payment sheet (default off until Bachs approves USD card payments), and set its card fee (default $1.00, $0-$50) added to every USD card checkout." },
  // 0351: the digital code store (wallet purchases fulfilled by prepaid suppliers)
  { method: "GET", path: "/api/store/products", auth: "session", category: "payments", description: "0351: the digital codes a member can buy from the Frenz Coin wallet — name, value, redemption country, instructions, wallet price. Never wholesale cost, supplier ids or a code." },
  { method: "GET", path: "/api/store/orders", auth: "session", category: "payments", description: "0351: the member's own digital code orders (purchase history). No codes." },
  { method: "POST", path: "/api/store/orders", auth: "session", category: "payments", description: "0351: buy a code from the wallet. store_reserve_order checks the server price, the redemption country and the balance and takes the coins with the order in one transaction (idempotent per member + key), then the supplier is asked for ~20 s; a slower order continues in the background checks." },
  { method: "GET", path: "/api/store/orders/[id]", auth: "session", category: "payments", description: "0351: one of the member's own orders; while it is being secured and a check is due, the supplier is asked once by the order's own reference (never a new purchase)." },
  { method: "POST", path: "/api/store/orders/[id]/reveal", auth: "session", category: "payments", description: "0351: the delivered code, to its buyer only (POST so nothing can prefetch it); every reveal is logged without the code." },
  { method: "GET", path: "/api/admin/store/suppliers", auth: "admin", category: "payments", description: "0351 Supplier finance: each supplier's API balance with its reading time, purchases, funding records and failures." },
  { method: "PATCH", path: "/api/admin/store/suppliers", auth: "admin", category: "payments", description: "0351: switch a supplier on or off, set its low-balance alert, clear a pause after a top-up." },
  { method: "POST", path: "/api/admin/store/suppliers", auth: "admin", category: "payments", description: "0351: read a supplier balance from its API now, or sync its catalogue (new products arrive off)." },
  { method: "GET", path: "/api/admin/store/products", auth: "admin", category: "payments", description: "0351: the store catalogue with wholesale cost and retail price." },
  { method: "PATCH", path: "/api/admin/store/products", auth: "admin", category: "payments", description: "0351: edit a product, set its USD price and redemption country, put it on sale." },
  { method: "GET", path: "/api/admin/store/fundings", auth: "admin", category: "payments", description: "0351: supplier top-ups recorded by admins (recorded, verified with evidence, or rejected)." },
  { method: "POST", path: "/api/admin/store/fundings", auth: "admin", category: "payments", description: "0351: record a supplier top-up with its reference and optional evidence (private bucket). Never added to a supplier balance." },
  { method: "PATCH", path: "/api/admin/store/fundings", auth: "admin", category: "payments", description: "0351: attach evidence to, verify (evidence required) or reject a recorded top-up." },
  { method: "GET", path: "/api/admin/store/fundings/[id]", auth: "admin", category: "payments", description: "0351: a 5-minute signed link to a top-up's evidence." },
  { method: "GET", path: "/api/admin/store/orders", auth: "admin", category: "payments", description: "0351: the order desk, filterable by status. No codes." },
  { method: "POST", path: "/api/admin/store/orders", auth: "admin", category: "payments", description: "0351: recheck an order at the supplier, release an undelivered one, refund a delivered one (compensating ledger entry), or reveal a code (logged)." },
  { method: "GET", path: "/api/admin/store/overview", auth: "admin", category: "payments", description: "0351 Financial overview: Bachs balances (stored reading or ?refresh=bachs), wallet liabilities and reservations, supplier balances and funding, marketplace sales, cost and profit." },
  { method: "GET", path: "/api/payments/card-usd", auth: "session-optional", category: "payments", description: "Does the payment sheet show Pay by card in USD, and its card fee? The admin switch, read with a 30-second cache; any failure reads as off." },
  { method: "PATCH", path: "/api/admin/downloads-counter", auth: "admin", category: "payments", description: "The download count under the paste box: the Sample ×10 test switch (shown labelled \"Sample total\"). Regenerates the landing and /downloads." },
  { method: "PATCH", path: "/api/admin/ads/studio", auth: "admin", category: "payments", description: "0337: set the percent All slots costs less while every Apps Studio spot is taken (0 to 90)." },
  { method: "POST", path: "/api/admin/lock", auth: "admin", category: "security", description: "0301: the admin dashboard lock — dashboard password, PIN, lock now, emailed setup and PIN-reset links, password change." },
  { method: "GET", path: "/api/admin/wallet/coin-withdrawals", auth: "admin", category: "payments", description: "Frenz Coin withdrawals: open first, then recent, with gross / fee / net, the recorded payout and the reference. Actions: the existing withdrawal routes." },
  { method: "GET", path: "/api/admin/wallet/coin-transfers", auth: "admin", category: "payments", description: "Frenz Coin Part 6: recent coin transfers (or one by ?id=) with sender, recipient, amount, fee, total, the corrections already made and what is still correctable. Read-only." },
  // Frenz Gift Coin Part 4 (0293): sticker gifts
  // Frenz Gift Coin Part 5: the Gift Box
  { method: "GET", path: "/api/gift/history", auth: "session", category: "payments", description: "The member's own received or sent sticker gifts (box=received|sent), newest first, keyset-paged, from each gift's stored snapshot; received rows show the share earned and its hold status." },
  { method: "GET", path: "/api/gift/convert", auth: "session", category: "payments", description: "The conversion rules a preview is drawn with (configured, version, the two legs). A preview only: convert_fgc prices the conversion again, and a changed version is refused." },
  { method: "GET", path: "/api/gift/gallery", auth: "session", category: "payments", description: "The member's sticker gallery: published, not archived stickers, their FGC wallet (due gift earnings released first) and whether gifting is configured." },
  { method: "POST", path: "/api/gift/conversation", auth: "session", category: "payments", description: "The 1:1 chat a sticker gift to a person lands in (exclusive posts' comments), found or created only on Send. Every direct-message rule applies." },
  { method: "POST", path: "/api/gift/send", auth: "session", category: "payments", description: "Send sticker gifts in a chat, or (0304, place: post or sub_post) on a post, where the gift shows in its comments and needs no chat. With quantity (Part 6, 0296 send_gift_batch): 1 to 10 copies and an optional note (200 characters), no PIN (owner decision; the app asks to confirm), atomic — every copy its own gift or none. Without quantity: one gift confirmed with the transaction PIN (0293 send_gift_with_pin). Price, share, commission, hold, totals and every chat rule are the database's. Idempotent on its key; posts one gift message per send after the commit." },
  { method: "GET", path: "/api/admin/gift/gifting", auth: "admin", category: "payments", description: "The stored sticker-gifting rules (recipient share / commission, hold, deposit cooldown, daily limit) or not configured." },
  { method: "POST", path: "/api/admin/gift/gifting", auth: "admin", category: "payments", description: "Save the sticker-gifting rules. Fresh password. Validated (checkGiftingRules, then save_frenz_gift_gifting), never adjusted, stale versions refused, audited in the same transaction." },
  { method: "GET", path: "/api/admin/gift/gifts", auth: "admin", category: "payments", description: "Gifts whose recipient earnings are still pending (past-hold ones first: their sender is under financial review)." },
  { method: "POST", path: "/api/admin/gift/gifts", auth: "admin", category: "payments", description: "Reverse a PENDING gift (a chargeback decision): the recipient's pending share back, the sender refunded in FGC, the commission reversed. Fresh password, audited, once. Never a released gift." },
  // Frenz Gift Coin Part 3 (0291): the conversion rules and the sticker catalogue
  { method: "GET", path: "/api/admin/gift/settings", auth: "admin", category: "payments", description: "The stored Frenz Gift Coin conversion rules (or not configured), with the round-trip percentage and an example round trip." },
  { method: "POST", path: "/api/admin/gift/settings", auth: "admin", category: "payments", description: "Save the Frenz Gift Coin conversion rules over the version being edited. Fresh password. Validated (checkConversionRules, then save_frenz_gift_conversion), never adjusted, stale versions refused, version bumped only on a change, audited in the same transaction." },
  { method: "GET", path: "/api/admin/gift/stickers", auth: "admin", category: "payments", description: "Every gift sticker (archived last), or one sticker's revision history with ?id=." },
  { method: "POST", path: "/api/admin/gift/stickers", auth: "admin", category: "payments", description: "Create or change a gift sticker (price in FGC, artwork, publish, order, archive). Fresh password. Validated by admin_save_gift_sticker, which keeps every revision and audits it. Never deletes." },
  { method: "POST", path: "/api/admin/gift/stickers/artwork", auth: "admin", category: "payments", description: "Upload sticker artwork: re-encoded with sharp to a 512 px WebP (and an animated WebP for animated input) in the ai-showcase bucket under gift-stickers/." },
  { method: "POST", path: "/api/admin/wallet/coin-transfers/[id]/correct", auth: "admin", category: "payments", description: "Correct a completed coin transfer (fee refund once, or a platform-funded credit to the sender). Reason, replay key, fresh password, audited. Never debits the recipient." },
  { method: "POST", path: "/api/coin/transfers", auth: "session", category: "payments", description: "Send Frenz Coins to a wallet number, confirmed with the transaction PIN (checked in the database with the transfer, 0282). One 403 for every PIN failure." },
  // Frenz Gift Coin Part 2 (0290)
  { method: "POST", path: "/api/gift/convert", auth: "session", category: "payments", description: "Convert between the member's own Frenz Coins and Frenz Gift Coins (either direction) at the server's audited rules, priced and moved in one database transaction (convert_fgc). Refused with config_missing / config_invalid until valid rules exist. Idempotent on its key." },
  // Frenz Coin Part 4.2 (0282): the transaction PIN
  { method: "GET", path: "/api/coin/pin", auth: "session", category: "security", description: "The member's own transaction-PIN state: available, set, locked until. Never the hash." },
  { method: "POST", path: "/api/coin/pin", auth: "session", category: "security", description: "Set the Frenz Coin transaction PIN (6 digits, twice, confirmed email). Never replaces an existing PIN." },
  { method: "POST", path: "/api/coin/pin/change", auth: "session", category: "security", description: "Change the transaction PIN with the current PIN (a counted, lockable attempt)." },
  { method: "POST", path: "/api/coin/pin/reset", auth: "session", category: "security", description: "Email a single-use 10-minute code to reset a forgotten transaction PIN. The same answer whatever happened." },
  { method: "POST", path: "/api/coin/pin/reset/confirm", auth: "session", category: "security", description: "The emailed code and a new transaction PIN. Single use, a few tries, clears the locks." },
  { method: "GET", path: "/api/admin/wallet/coin-deposit-reversals", auth: "admin", category: "payments", description: "Frenz Coin deposit refunds and chargebacks (0280): disputes, open shortfalls, partial refunds to review, history." },
  { method: "POST", path: "/api/admin/wallet/coin-deposit-reversals", auth: "admin", category: "payments", description: "Record a coin deposit refund or chargeback confirmed in the Flutterwave dashboard; the charge is re-verified first. Fresh password." },
  { method: "POST", path: "/api/admin/wallet/coin-deposit-reversals/[id]", auth: "admin", category: "payments", description: "Record a coin deposit dispute's outcome, settle a shortfall, or apply a partial refund held for review (its share only, after the hold). Once only, audited. Fresh password." },
  { method: "GET", path: "/api/admin/wallet/crypto-deposits", auth: "admin", category: "payments", description: "Frenz Coin deposits in stablecoins (0319), by status (waiting for a decision by default), each with the transaction's explorer link." },
  { method: "POST", path: "/api/admin/wallet/crypto-deposits", auth: "admin", category: "payments", description: "Approve (credit through the normal deposit settle, on the deposit hold; optionally the amount actually received, with a note) or reject (with a reason the member is told) a crypto deposit. Once only, audited. Fresh password." },
  { method: "POST", path: "/api/admin/wallet/crypto-withdrawals", auth: "admin", category: "payments", description: "A crypto coin withdrawal was sent by hand: record the transaction (validated for its chain; one transaction per withdrawal) and complete it through resolve_withdrawal. Fresh password." },
  { method: "GET", path: "/api/admin/flutterwave/reviews", auth: "admin", category: "payments", description: "Plan billing waiting for a person (0274 plan_billing_reviews)." },
  { method: "POST", path: "/api/admin/flutterwave/reviews", auth: "admin", category: "payments", description: "Apply a proven renewal once, or resolve / dismiss a review (fresh password)." },
  { method: "POST", path: "/api/admin/flutterwave/test", auth: "admin", category: "payments", description: "Part 5: test the saved Flutterwave key with one read-only call — a fixed code and copy, never the key or provider text. Audited." },
  { method: "GET", path: "/api/admin/flutterwave/transactions", auth: "admin", category: "payments", description: "Part 5: payment attempts across the existing ledgers plus the webhook log, filtered by provider / purpose / reconciliation state / reference." },
  { method: "POST", path: "/api/admin/flutterwave/transactions", auth: "admin", category: "payments", description: "Part 5: recheck ONE attempt by reference through its purpose's existing idempotent settle path (fresh password, rate limited, audited)." },

  /* ── story highlights (Stories Part 5, 0289 — lib/social/story-highlights.ts) ── */
  { method: "POST", path: "/api/stickers/video", auth: "session", category: "feed", description: "0303: save a video sticker the member made in the browser (a ≤3 s square silent clip + poster, both their own uploads); it goes into their sticker library." },
  { method: "POST", path: "/api/stories/[id]/gift-conversation", auth: "session", category: "feed", description: "The 1:1 chat a sticker gift for this story is sent into, found or created only when Send is pressed. The same gates as a story reply: the caller can see the story, it is not their own, and every direct-message rule applies." },
  { method: "GET", path: "/api/stories/settings", auth: "session", category: "feed", description: "The caller's story settings (0313): default audience, who may reply, resharing — the defaults when never saved." },
  { method: "PATCH", path: "/api/stories/settings", auth: "session", category: "feed", description: "Change the caller's story settings: defaultAudience (everyone | close_friends), replies (everyone | following | off), allowReshare." },
  { method: "GET", path: "/api/stories/hidden", auth: "session", category: "feed", description: "The people the caller hides their stories from (Hide story from), newest first." },
  { method: "POST", path: "/api/stories/hidden", auth: "session", category: "feed", description: "Hide the caller's stories from one person (up to 1000)." },
  { method: "DELETE", path: "/api/stories/hidden", auth: "session", category: "feed", description: "Show the caller's stories to one person again." },
  { method: "GET", path: "/api/stories/highlights", auth: "session-optional", category: "feed", description: "A member's highlights as the caller may see them (the stories visibility rule); empty, never an error, when they may not." },
  { method: "POST", path: "/api/stories/highlights", auth: "session", category: "feed", description: "A new highlight from the caller's own stories (title up to 30 characters)." },
  { method: "GET", path: "/api/stories/highlights/[id]", auth: "session-optional", category: "feed", description: "One highlight with its stories, if the caller may see its owner's stories." },
  { method: "PATCH", path: "/api/stories/highlights/[id]", auth: "session", category: "feed", description: "Rename a highlight or pick one of its stories as the cover (owner only)." },
  { method: "DELETE", path: "/api/stories/highlights/[id]", auth: "session", category: "feed", description: "Delete a highlight; files nothing else uses are deleted after (owner only)." },
  { method: "POST", path: "/api/stories/highlights/[id]/items", auth: "session", category: "feed", description: "Add one of the caller's own stories to their highlight." },
  { method: "DELETE", path: "/api/stories/highlights/[id]/items", auth: "session", category: "feed", description: "Take a story out of a highlight; the last one out deletes the highlight." },
  { method: "POST", path: "/api/stories/highlights/[id]/views", auth: "session-optional", category: "feed", description: "Record that the caller opened someone else's highlight (first view only; never the owner; only if they may see it)." },
  { method: "GET", path: "/api/stories/highlights/[id]/views", auth: "session", category: "feed", description: "The highlight owner's own list of who viewed it, newest first, with the real total." },
  { method: "GET", path: "/api/sounds/library", auth: "session-optional", category: "feed", description: "0308: the Sounds page list — trending, new, For you (creators the caller follows) or Saved — by tag chip or search. Trending and New are cached at the CDN for a minute; the personal tabs never are." },
  { method: "GET", path: "/api/sounds/saves", auth: "session-optional", category: "feed", description: "0308: the caller's saved sound ids (none when signed out)." },
  { method: "POST", path: "/api/sounds/saves", auth: "session", category: "feed", description: "0308: save or unsave one public sound." },
  { method: "GET", path: "/api/sounds/from-post/[postId]", auth: "session-optional", category: "feed", description: "0308: the reel sound ring — redirects to the reel's sound page (its carried sound, or its original sound made on first use), else to the creator's profile." },
];

export function getApiEndpoints(): ApiEndpoint[] {
  return API_ENDPOINTS;
}

/** The route file that should back an endpoint path (relative to repo root). */
export function routeFileFor(path: string): string {
  return `app${path}/route.ts`;
}
