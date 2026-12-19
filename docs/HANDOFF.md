# Hand-off — start here in a new session (updated 2026-10-09; latest delta 2026-11-01 below)

For AI assistants and engineers picking this repo up without prior context.
Read `AGENTS.md` first, then this file. This is the **current state**; the
governing rules live in `AGENTS.md`, `docs/CONSTITUTION.md` and the registries.

## 0y · 2026-12-19 — Promote a post (Everywhere): the post is the ad (migration 0363, branch claude/relaxed-hamilton-es1hgb)

Owner: "I want ad can be created directly from a post and it publish everywhere, just like Tiktok and Snapchat, without uploading separate video. They can create ad from uploaded and select duration, format, type (by view and duration), region and payment." Decisions the same day: **iPhone too, paid from the wallet** (this reverses the 0n rule below for this feature — the owner chose it knowing Apple made Meta use IAP for boosts; it is an App Review risk), **a long video plays its first part** (up to each format's limit) and "Watch full video" opens the post, and **one admin "Everywhere" price**.

- **Run migration 0363 before deploying.** It is off until the admin sets a price and switches it on (Admin → Ads → Self-serve rules → Promote a post).
- Server: `lib/ads-platform/promote-rules.ts` (who may promote what, which placements fit, how much plays, the views split), `promote-server.ts` (`createPromotion` makes one campaign per fitting placement, each with ITS OWN creative from the post in that placement's format; `submitPromotion` is the existing submit). `submitApplication` no longer copies the primary creative to siblings for a bundle. Routes `GET/POST /api/ads/promote`, `POST /api/ads/promote/submit`; payment is the existing `/api/ads/payment/create`.
- Price: `ad_everywhere_quote` (0363) splits the one price across the application's live campaigns (the smallest id takes the remainder). By views, the target is split the same way.
- Players: the serving pool carries `post` and `play`; the website's ad player, the detail sheet and the app's Feed card stop at `play` and say "Watch full video" (`promote-play.ts`, import-free; the app keeps a checked copy). In the app the tap opens the post in the app.
- Screens: app `app/promote.tsx` (from your post's "Promote this post" button or its ⋯ menu); website `/advertise/promote?post=` (from your post's ⋯ menu).
- Only a member's own native upload (platform "frenz"), published, public, not 18+, with a photo or video. Saved videos from other sites can't be promoted.

## 0x · 2026-12-18 — App: chat media, Secret Chats, wallpapers, group settings, Stories/Discovery/Ghost settings, AI Text to Video

Owner: "Ai and others aren't done… profile settings… chat placeholder… upload media, files, voice note… chat Wallpapers, private chat and all". In that order: chat, then settings, then AI.

- **Chat sending** (`features/chat/send-files.ts`, `AttachSheet`, `VoiceRecorder`): photos, videos, documents, audio, voice notes with live waveform, location (confirm first), contact, poll, gift. Upload progress shows on the bubble; a retry skips files already uploaded. Limits mirror `lib/social/message-media.ts` (a test compares them).
- **Chat receiving** (`MessageParts.tsx`): media grid with a swipe viewer, voice notes, file cards (open through the leave warning), places (`openInMaps`, Apple Maps or geo: only), contact cards.
- **Wallpapers**: "Both of you" (`PATCH /api/conversations/[id]`) or "Only you" (`/api/chat-appearance-preferences`, now Bearer). Either must be a Frenz-storage URL (`lib/storage/own-url.ts`).
- **Secret Chats** (`features/secret/*`, `app/secret/[id].tsx`): the website's scheme exactly (ECDH P-256, AES-GCM, x-coordinate key). Interop is tested both ways against Node WebCrypto. The key stays in this phone's Keychain/Keystore. The server keeps one key per account, so moving Secret Chats to a phone asks first. They open behind a new Security lock. `expo-crypto` is native, so this needed new builds.
- **Chat extras**: Media, links & files sheet (`MediaSheet.tsx`); group photo, name and "Only admins can send" (`GroupSettings.tsx`); a plain member in an admins-only group sees a note instead of the composer. Swipe right to reply; an emoji sheet. The group photo must be in Frenz storage (a server test guards it).
- **Settings**: Stories (audience, replies, resharing, Hide story from), Discovery (new `GET /api/discovery/settings`), Ghost Mode (writes the existing privacy and presence settings; each store is reverted separately). The wording is checked against the website's lib files.
- **Frenz AI**: `resolveAiSubject` reads `getRequestSupabase`, so every AI route accepts the app's Bearer. Top-up, subscription and wallet-transfer routes are still cookie-only. **Text to Video** is native (`app/ai-video.tsx`): server quote, held idempotency key, a poll that slows over time, and the result plays in the app. **On iPhone it doesn't generate** until Apple IAP exists (`canGenerate`). The other AI tools still open the website.
- **Release pipeline**: a stray `done` made the build-links step exit 2 after printing every link. Fixed, and `release.test.ts` now runs `bash -n` on every workflow script.
- **Still open**: the assistant (`/api/assistant`) is a website/downloader helper. Its prompt and suggestions are about downloading from other platforms, so it was not put in the app; it needs app-specific knowledge first. Also still open: presence schedules (no GET yet), relationships, Image to Video and the audio tools in the app, IAP (task 18).

## 0w · 2026-12-18 — App: every build kept up to date (preview APK, Play Store, App Store)

Owner: "make all updates build on all — App Store and Play Store — so one doesn't lag behind". `.github/workflows/mobile-preview.yml` is now the release pipeline. On every app push to main, once the checks pass:

1. It publishes the EAS Update to **both** channels: `preview` (the test APK) and `production` (the store builds).
2. `runtimeVersion` is now the native **fingerprint** (app.json), so an update only reaches builds whose native layer matches and can never crash an older binary.
3. When the fingerprint has no build yet (a native change), it starts the missing builds: Android preview, Android production, and iOS production once the repo variable `IOS_RELEASES=on`. It checks `eas build:list --runtime-version` first, so a build is never started twice.
4. Production Android builds auto-submit to Play internal testing once the `GOOGLE_SERVICE_ACCOUNT_JSON` secret exists. Google requires the first .aab to be uploaded by hand.

Builds made before this change (runtime "1.0.0", including the first preview APK and the first production .aab) no longer receive updates. Use the builds this pipeline starts.

## 0v · 2026-12-18 — App: premium loader, TikTok-style instant feed video, instant History

- **Loader** (`src/components/AppLoader.tsx`): a soft light sweeps across the F, clipped to the letter itself; a slim violet line shows only on a slow start; a FRENZ wordmark sits at the foot. On the way out the F lifts while the page fades. It now also waits (max `LOADER_FEED_WAIT_MS` 2.5 s, 6 s failsafe) for the feed's first video to draw its first frame (`src/lib/boot-signal.ts`), so the feed opens already playing.
- **Feed** (`FeedCard` + `warmVideoIds`): the video in view, 2 ahead and 1 behind have live players. They load behind their posters (TextureView on Android), and the poster lifts on the first frame, so scrolling onto a video starts it instantly. The posters of the next 6 posts are prefetched.
- **History**: a source is looked up once and cached (`mediaSourceFor`). A tap starts it before the viewer opens, and the viewer keeps players ready for the next and previous items, so stepping is instant.
- **CI fix**: `/api/explore/topics` (Explore 2.0) caches on purpose and was missing from the no-store carve-out in `next.config.ts`; that's why CI on main was red.

## 0u · 2026-12-18 — App: a real app loader

Owner: "can you set up app loader". The native splash (expo-splash-screen, app.json) now shows the Frenz mark at 160 on white / #050816 dark — the same ground as the website's boot splash — and `src/components/AppLoader.tsx` takes over in JS: the same mark, breathing while fonts load and the saved sign-in is read (`loaderReady` in `src/lib/app-loader-rules.ts`), then a 400 ms fade-and-pop. It never flickers (350 ms minimum) and never traps you (6 s failsafe). The native splash is hidden at once so there's no double hand-off. Guarded by `src/lib/app-loader.test.ts` (splash ↔ loader size/colours must match). The JS loader arrives over the air on the preview channel; the native splash colours need a fresh build.

## 0t · 2026-12-18 — App: the feed card catches up with the website

`apps/mobile/src/features/feed/` — FeedCard + CardParts + PostMenu: "@x reposted" line, Follow (one tap; unfollow
only in ⋯), ⋯ menu as a sheet (Share, Copy link, Download, Follow/Unfollow, Mute, Hide, Not interested, Report with a
reason), albums you swipe (n/N + dots), the view count on videos, Wow flavours on a long-press of the heart (the
website's eight, `POST_REACTIONS` in the SDK), Repost with its count (undo = DELETE), Gift on the post (lands in its
comments via /api/gift/send `place`), Send, a caption with tappable #tags/@mentions and "more", and the server's
comment preview. `/api/mute/[id]` now takes the app's Bearer token. Not in the app yet: the website's client-side
"why this is in your feed" chip (computed in smart-feed.tsx, not sent by the server), polls in the feed, and
collections ("Save to collection").

## 0s · 2026-12-18 — App: Face ID locks, moving gifts, History playback, reel fit, stretchy cover

- **Locks** (`apps/mobile/src/lib/lock-rules.ts`, `device-lock.ts`, `app/security.tsx`; Settings → "Face ID & passcode"):
  Private History, showing the wallet balance, and wallet payments each ask for Face ID / Touch ID / the phone's
  passcode (PIN on Android). All on by default; turning one off needs the unlock. Kept in the Keychain, per phone. A
  phone with no passcode has nothing to ask for (the page says so). Every wallet spend (store, top-ups, ads, gifts,
  convert) calls `confirmWalletPayment` first — `src/lib/locks.test.ts` fails on any new unguarded spend.
- **Checkout** (Bachs) opens in the in-app sheet with no "You're leaving" notice (owner); real websites still warn.
- **History playback**: saving asks for add-only Photos access, which can't read back — the viewer now asks for read
  access once (even "Limited" covers what Frenz added) and otherwise downloads the server copy to the cache (same
  save id, never a second save). AVPlayer can't play the streamed file, which was the crossed-out play icon.
- **Gift stickers move**: `features/gift/Sticker.tsx` plays the website's 48-frame turntable strips one sticker at a
  time (the chosen gift on the sheet loops). Old gifts' flat SVGs now show the 3D still from www.
- **Reels** follow the website's fit rule (`features/feed/reel-fit.ts`): only 9:16 and taller fills the screen.
- **Profile cover** stretches on a pull-down instead of the page dragging away from it (`features/me/cover-stretch.ts`).
- The Photos permission text changed (app.json): needs a new native build to show.
- **Gifts in comments** move too (`features/gift/CommentGift.tsx`, with the website's gift badge); the SDK's
  `PostComment` now carries the `gift` the comments API already sent.
- **Native builds**: `apps/mobile/eas.json` + `.github/workflows/mobile-build.yml` (Run workflow → android/ios,
  preview/production) build the real app on EAS Build. Android preview = an .apk to install directly. iOS waits for
  the Apple Developer account (and `eas credentials` once). Expo Go can't show the app's own permission texts or use
  Face ID on iPhone — the native build can.

## 0r · 2026-12-18 — App: Explore 2.0 (video-first discovery)

From the owner's Explore 2.0 brief. `apps/mobile/src/app/(tabs)/explore.tsx` is one virtualized list: header, search
(opens /search), categories For You · Videos · People · Popular · Following (each loads its own content). For You:
featured video (first in hot-score order), Trending on Frenz, Recommended creators, Popular this week, Trending
topics, Creators to watch, Around you, then "More to discover" paged from the app feed (format=reel), never repeating
a video. Pure rules in `features/explore/discover.ts`; data in `use-explore.ts`; pieces in `DiscoverParts.tsx`.
Topic → `app/explore-topic.tsx` (category: /api/explore?category=; hashtag: /api/search type=video).

Server: `/api/explore` gained `kind`, `window=week` (last 7 days) and `limit` (≤48) — `getFeed` sinceDays/kind;
new `GET /api/explore/topics` (getTrendingTags, real counts). SDK: `explore(signal, query)`, `exploreTopics`, typed
`search(q, signal, type)` with `tags`.

Known limits: no per-video "trending" flag exists, so the badge marks only the top hot-score videos; no duration in
/api/explore (shown only for feed videos); Around you is people by profile city/country (no location-tagged video
query exists); hashtag topics match caption text; no haptics or image-cache package (new native deps → new build).

## 0q · 2026-12-18 — App: Arcade, and saving is Pro (5 free per account + phone) (0359)

- Profile's **Tools** sheet is now **Arcade** (`apps/mobile/src/app/arcade.tsx`, route `/arcade`). History left it: Scan & Rewatch's "See all" opens History.
- **Saving from a link in the app is for Pro and Business.** A free member gets 5 free saves, counted for the account and the phone together. Enforced in `GET /api/v1/app/media/file` (`lib/downloads/app-free-saves.ts`, `claim_app_free_save`). The free save is taken after the daily limit allows the save; the same link and format retried counts once. When the 5 are used: 402 `upgrade_required`.
- The phone is a random install id the app keeps in the Keychain (`apps/mobile/src/lib/device-id.ts`), sent as `X-Frenz-Device`; the server stores only an HMAC of it. Rows survive account deletion (user set to null), so delete-and-sign-up doesn't refill a phone.
- `GET /api/v1/app/config` now returns `saves { pro, freeLimit, freeUsed }`; the screen shows "3 of 5 free saves left" and disables Save at 0.
- **No upgrade button in the app yet:** buying Pro on iOS needs in-app purchase (planned, needs App Store Connect products).
- **Migration 0359 must be applied before deploying.** Free saves fail closed without the table. Checked in PGlite with 4 mutants (`supabase/tests/0359_app_free_saves.pglite.mjs`).

## 0p · 2026-12-18 — Airtime, data & bills from the wallet (0358, pushed to main)

- **What:** members top up any phone (airtime, data) or pay a bill from Frenz Coins. App: Wallet → "Airtime, data & bills" (`apps/mobile/src/app/topups.tsx`). Routes: `POST /api/topups/lookup`, `GET /api/topups/plans`, `POST /api/topups/orders`; follow an order with `GET /api/store/orders/[id]`.
- **Supplier:** DT One (already the gift-card supplier, same keys). Lookup `POST /lookup/mobile-number`; plans `GET /products?type=FIXED_VALUE_RECHARGE&operator_id=…` or `&service_id=3&country_iso_code=…`; buy `POST /async/transactions` with `credit_party_identifier`. All from the API reference, read 2026-12-18.
- **Engine:** a top-up is a `store_orders` row of kind `topup` (migration 0358). Same reserve → submit → check → settle/release, same ledger, sweep and admin desk. Delivered = DT One COMPLETED. No code is stored and `reveal` refuses top-ups.
- **Price:** read live and priced on the server: wholesale USD × (1 + `topup_margin_bps`), rounded up, + `topup_markup_cents`. Default 6 %, no flat amount. Editable at Admin → Store → DT One card. The purchase re-reads and re-prices the plan; the shown price must match or nothing is taken.
- **Not sold yet (planned):** ranged plans (the member types the amount, e.g. most prepaid electricity) and any plan needing more than the recipient (sender, beneficiary, statement reference). Bills appear only where the DT One account's price list includes Utilities, so ask DT One to enable it.
- **Apple:** real-world goods used outside the app, so paid from the wallet (guideline 3.1.3(e)), never IAP.
- **Migration 0358 must be applied to live Supabase** before the routes work. Checked in PGlite with 4 mutants (`supabase/tests/0351_digital_store.pglite.mjs`).

## 0o · 2026-12-18 — App look: lilac ground, cover-only tint, solid violet (pushed to main)

- Owner: the violet/pink top tint is only for the profile cover when there is no cover picture (own profile, someone else's, the edit preview). Every other page sits on a very light lilac ground (new token `frenz-app-ground`, #F9F5FF; the website's `frenz-page` stays white). Cards stay white; controls are white or Liquid Glass, text black, accents violet.
- `Screen`'s `band` and `BrandBand` are gone. Main buttons, the send button and sent chat bubbles are solid violet (no blue gradient); empty states and avatar rings are solid violet. `apps/mobile/src/theme/cover-tint.test.ts` fails if the tint shows up outside the covers.
- Native header buttons use `HeaderGlassButton` (iOS 26 draws their glass itself; a GlassButton there showed two rings).

## 0n · 2026-12-18 — Ad campaigns in the app, paid from the wallet (pushed to main)

- `advertiserRoute` (lib/ads-platform/advertiser-route.ts) now signs in with `getRequestSupabase(request)`: cookie on the web, Bearer in the app. Every advertiser/payment ad route gets this; teeth test in `features/ads-platform/advertise-client.test.ts`.
- SDK: `saveAdDraft`, `discardAdDraft`, `adUploadTicket`, `finalizeAdUpload`, `submitAdCampaign`, `payAdCampaign` (region "world" = wallet rail, never an amount), `adPayment`, `setAdCampaignPaused`. `lib/sdk/ads.test.ts` checks every key sent is one the route reads.
- App: `apps/mobile/src/app/ads.tsx` (Wallet → Spend your wallet → Ad campaigns). New ad: format → placement → length (list prices from `rpc/ad_catalog`), business name, campaign name, one picture (server checks the bytes), headline, description, link, rules → locked quote → confirm → pay from wallet → payment status. My campaigns: read under RLS, pause/resume.
- App scope is fixed-length campaigns with one picture. Views-based, video, slideshows, several placements, location targeting and stats stay on the website. Rules copied into `features/ads/ad-spec.ts` are checked against the website's files by its test.
- Apple: business ads that send people to the advertiser's own website are a grey area, lower risk than in-app digital goods. Never add "boost my post/profile" paid from the wallet on iOS (Apple made Meta use IAP for boosts) — **except Promote a post, which the owner chose on 2026-12-19 knowing the risk (see 0y)**. Still open with the owner: iOS handling of gifts, AI credits, Pro and Exclusive.

## 0m · 2026-12-18 — Bank-transfer top-ups through the Bachs virtual account (pushed to main)

- **Bachs facts (docs.bachs.io/guides/virtual-accounts/overview, read 2026-12-18):** ONE permanent NGN number per Bachs
  account, not one per customer. A deposit is a signed `collection.succeeded` with `checkout_id: null` and the sender
  details (any may be null). Fee 1 %, at most ₦300. A deposit cannot be refunded through the API. A per-member number
  would need a Connect account per member, each with that member's own BVN (not built: an owner and legal decision).
- **Migration 0357** (APPLIED to the live project 2026-12-18 at the owner's request, checked: tables, functions, RLS on, service role only): `bachs_virtual_accounts`, `bank_transfer_deposits`,
  `bank_transfer_payers`, and `record_` / `credit_` / `flag_bank_transfer_deposit`. Exercised on a local Postgres 16
  with stand-in tables: a redelivery changes nothing, a second credit is a duplicate, a rejected deposit only reopens by an admin.
- **Matching** (`lib/bachs/virtual-account.ts`): first a sending account the member has paid from before, then exactly one 10-digit
  wallet number in the narration. Anything else goes to Admin → Frenz Coin → **Bank transfers**. The credit is the settlement
  converted at the checkout naira rate, rounded down, through the normal `coin_deposits` row and hold.
- **Member:** `GET /api/coin/bank-transfer`, and the website's `/wallet/deposit` shows the number and the wallet number to copy.
- **To switch it on:** Bachs turns on the virtual accounts capability (automatic for a Nigerian live account). The live key needs
  `virtual_accounts:read` and `virtual_accounts:write`. Then Admin → Frenz Coin → Bank transfers → "Get the number from Bachs".
  Until then members see nothing new.
- **App:** Wallet → Add Frenz Coins has a "Bank transfer" choice (the number, the wallet number to copy, your recent transfers).
  Wallet → **Gift cards & codes** (`apps/mobile/src/app/store.tsx`) is the website's store paid from the wallet: browse, buy
  (the server re-prices and takes the coins with the order), track the order, show the code. The store routes now take the
  app's Bearer. Codes are used outside the app, the category Apple lets apps sell without in-app purchase.
- **Not yet in the app:** ad campaigns, AI credits, Pro and Exclusive paid from the wallet (AI/Pro/Exclusive wait on the
  owner's Apple decision: hide, StoreKit, or wallet with the review risk).

## 0l · 2026-12-18 — Native app: Archived chip, Add Frenz Coins through Bachs (pushed to main)

- **Messages inbox:** Archived is now a chip beside All / Unread / Groups / Requests (it was a row under the list).
- **Add Frenz Coins in the app** (`apps/mobile/src/features/wallet/AddCoinsSheet.tsx`): the website's Bachs hosted checkout.
  `/api/coin/deposits` and `/verify` now take the app's Bearer. The SDK has `startCoinDeposit` and `verifyCoinDeposit`, and
  `coinWallet().deposits` carries the min, max and hold. The checkout opens in the in-app browser; when it closes the app verifies the
  reference. The webhook credits it regardless. No Apple IAP: an owner decision, with the 3.1.1 risk noted in `apps/mobile/README.md`.
- **Not built yet:** Bachs virtual accounts (no API spec in the repo; docs.bachs.io isn't reachable from the dev sandbox).
  AI credits, ad campaigns and subscriptions in the app are not paid from the wallet yet.

## 0k · 2026-12-18 — Native app: wallet in Profile, gifts, other profiles, chat options (pushed to main)

- **Routes that now take the app's Bearer** (getRequestSupabase, verified with getUser): `/api/coin/wallet`, `/api/coin/history`,
  `/api/gift/{gallery,history,send,conversation,convert}`, `/api/report`. Their route tests mock `request-client` too.
- **New routes:** `GET /api/conversations/[id]` (a chat's settings; members only; a peek) and
  `GET /api/v1/app/people/[handle]` (another member's profile through `getPublicProfile` + `listUserPosts`; tests pin the
  private / blocked cases).
- SDK: wallet, gift, conversion and person-profile calls; `lib/sdk/gifts.ts` (note rules, formatting and the conversion
  preview) is compared with the website's own functions in `lib/sdk/gifts.test.ts`.
- **App:** wallet only from Profile, no Send / deposit / withdraw (App Store: buying coins in an iOS app needs Apple's
  in-app purchase; that's an owner decision, not built). Its "not a bank account" note is plain wording, not legal text —
  have it checked (docs/PAYMENTS.md lists the regulatory position as unconfirmed).
- Not yet in the app's chat: sending photos/videos/voice notes, location, contacts; saving media to the phone.

## 0j · 2026-12-18 — Native app: Explore split, Messages glass (pushed to main)

- **Explore was the Add-friends page.** It is now three: Explore tab (people-around-you rail from
  `peopleSuggestions(limit, signal, "nearby")`, falling back to general suggestions with an honest label; trending
  videos in a 2-column `PostGrid`), `/friends` (search people, requests, suggestions; no grid) and `/search`
  (people + posts). Shared parts: `apps/mobile/src/features/explore/PeopleParts.tsx`. Home/Profile/Reels search and
  add-friend buttons point at `/search` and `/friends`.
- SDK: `SUGGESTION_FILTERS` (pinned to `lib/social/graph/suggestions.ts` in `lib/sdk/account.test.ts`).
- Messages: header buttons are `GlassButton`, the search field is `GlassSurface`, a hairline separates chats.

## 0i · 2026-12-18 — Native app: Create, Reels fix, phone updates from main (pushed to main)

- **Phone updates:** `.github/workflows/mobile-preview.yml` published only from `feat/mobile-phase-0`, so nothing merged to
  main reached the phone until now. It publishes on every push to main that touches the app or the SDK.
- Reels is a stack page (`apps/mobile/src/app/reels.tsx`): a native tab hidden from the bar can't be opened on iOS.
- Create: `composeRoute` and `/api/stories` take the app's Bearer; the app's Post, Reel and Story composers are in
  `apps/mobile/src/features/create/` (rules mirrored in `media-rules.ts`, pinned to the server by `media-rules.test.ts`).
  `expo-video-thumbnails` makes video covers; Expo Go has it, but the store build needs a new binary.
- What's missing: `apps/mobile/README.md` → Create row.

## 0h · 2026-12-18 — Native app: Profile and Settings (pushed to main)

- 15 account routes take the app's Bearer sign-in (profile details and location, privacy, notification settings,
  presence, home preferences, account delete and export, story and discovery settings, block);
  `app/api/account/native-account-routes.server.test.ts` fails if one goes back to cookie-only.
- **SDK fix:** `action()` sent POST whenever no method was given, so every plain-route read from the app (search,
  friends, suggestions, explore, comments, group members, reactors, starred, polls) went out as POST and was
  refused. A call with no body is now GET; `lib/sdk/account.test.ts` pins it. A refused plain route keeps its JSON
  body as `FrenzsaveError.details`.
- App: `edit-profile.tsx`, `account/[section].tsx` with `features/settings/sections.tsx`; the rows, choices and
  limits are data in `features/settings/spec.ts`, and `spec.test.ts` reads the server files and fails on a key or
  value the server would refuse. Photo and cover upload: `features/me/profile-photo.ts` (bucket `media`, own folder).
- What's still missing: `apps/mobile/README.md` → Profile and Settings row.

## 0g · 2026-12-18 — Native app: Messages (pushed to main)

- Every `/api/messages/*` and `/api/conversations/*` route takes the app's Bearer sign-in (`getRequestSupabase`);
  `native-chat-actions.server.test.ts` fails if one goes back to cookie-only. New `POST /api/conversations/direct`.
- SDK chat calls in `lib/sdk/client.ts`, pinned by `lib/sdk/chat.test.ts`. Typing and Online use the website's
  Realtime channels (`apps/mobile/src/features/chat/live.ts`); the app watches `presence:online` but never tracks itself.
- What the app's Messages still lacks: `apps/mobile/README.md` → Messages row.

## 0f · 2026-12-17 — Frenz native app, Phase 0 (branch `feat/mobile-phase-0`, not merged)

- New Expo SDK 58 app in `apps/mobile` (bundle/package `com.frenzsave.app`). It imports `lib/sdk` and
  `lib/platform/design-tokens.ts` through aliases instead of copying them. Root `tsconfig.json` and `vitest.config.ts`
  now exclude `apps/`, nothing else in the website changed.
- Working: tabs, light/dark/system theme, Supabase email sign-in with the session in SecureStore, and the Me screen
  calling `/api/v1/app/me` with a Bearer token. Pending owner setup: Google redirect URL, Apple provider in Supabase.
- Scan & Rewatch never sends third-party links anywhere (App Store 5.2.3); only own media and Frenz links.
- Current state, route table (39 of 609 routes accept Bearer) and store-policy findings: `apps/mobile/README.md`.

## 0e · 2026-12-16 — Profile header redesign (owner's "Option A"; pushed to main)

- `design/ProfileHeader.dc.html` → `features/profile/profile-hero.tsx`, on both the owner's and a visitor's profile
  (`app/u/[handle]/page.tsx`): a 176 px cover, "Edit cover", a 92 px avatar, a soft fuchsia streak pill, a 26 px name, the
  type badge beside the handle, location + website + joined in one meta row, figures with glyphs on the band (no card),
  44 px Edit / Share / QR buttons. The visitor's joined date stays under the grid (owner).
- The lilac band (`ProfileBand`, globals.css `.fz-profile-band`) is two static CSS gradients — no image, blur, filter or
  animation (owner: "make sure the gradients are light weight"). The sections' wrapper carries `.fz-profile-band-tail`:
  the same tint continues behind the tabs (no white gap — owner screenshot) and fades into the grid over 180 px.
- No cover picture: `.fz-cover` is now the band's violet + pink glow, lighter (owner), instead of the sky blue.
- Landing + /downloads (owner, marked screenshot): the glow below the hero video (`.fz-glow`) is now the profile band's
  violet + pink glow, from the video's foot to the rights notice; the rings are gone. Alpha radials only, no mask.
  The video's dim (`.fz-hv__shade::before`) eases out over its last 30 % and the glow carries the hero's violet past the
  video's foot — no hard line or white strip under the paste box (owner, marked screenshot).
- Location moved back into the meta row beside joined (the 2026-12-12 separate line is superseded by the design).

## 0d · 2026-12-11 — Korapay for Africa, crypto for the rest of the world, Paystack / Flutterwave off (NOT pushed)

- Every paid button opens a region page (Africa / Rest of the world). Africa → Korapay, checked against the device's time
  zone, then the IP (VPN-proof); an Africa pick from outside Africa is blocked. Rest of the world → crypto through the
  wallet. Full rules: `docs/PAYMENTS.md` → "CURRENT (2026-12-11)".
- Korapay plans are a monthly one-off; Pro trial off; old Paystack / Flutterwave renewals run out; withdrawals →
  Korapay payouts (through the Railway worker's whitelisted IP with `KORAPAY_VIA_WORKER=1`) or crypto.
- Migrations 0346 (Korapay rail) and 0347 (`pay_with_coins`) apply on push — probe them live afterwards.
- Owner to do: `KORAPAY_SECRET_KEY` in Vercel + redeploy; webhook URL `https://www.frenzsave.com/api/korapay/webhook`;
  DCC on in Korapay; whitelist the Railway IP and redeploy the worker (it needs the relay route); fund the NGN payout balance.

## 0c · 2026-12-04 — Hero videos: two videos take turns on the landing, /downloads and the Frenz AI hero (NOT pushed)

- **Off until filled.** Admin → Landing → **Hero videos**: upload (R2 first; Supabase `post-media/hero-videos/` when R2
  refuses or is missing — Supabase bills egress per view) or paste DIRECT links; switch on; Save. Or fill
  `HERO_VIDEO_DEFAULTS` in `lib/hero-video/model.ts` (the saved `settings` row `hero_videos` wins). No migration.
- Exactly 2 slides, each ≤ 30 s, MP4 (H.264) / WebM. MOV/HEVC is refused with a reason (Chrome can't decode it). A
  YouTube/TikTok/Drive page link is refused (it needs an embed player — not on the landing's first screen).
- Save probes every link from the server (4 kB range read: real video/image, byte ranges for iPhones) and revalidates
  `/` layout. Owner's design (screenshot 12-04): the video fills the top of the page behind the status bar, header and
  words (inside `HeroFx video=…` — the wave/robot are not fetched or drawn), one pill under the header = dots | speaker |
  Hide Text (`hero-video-controls.tsx`), the words sit on the lower picture, the paste box overlaps the fade, white below.
  Swipe by hand (`use-hero-swipe.ts`, by id `fz-hero-swipe`), auto turns on `ended` with a cross-fade, muted on load,
  paused off screen, dropped-frame guard (sessionStorage `frenz:hero-video-tired`), no video on 2G / Data Saver / Reduce
  Motion / low memory. All of it is code-split (`features/hero-video/lazy.tsx`): with videos off the pages ship the
  same JS as before. ⚠️ LCP: with videos on, Poster 1 (an `<img>`, preloaded) is the LCP element — measured slow-4G + 4×
  CPU: median ~0.12 s after the text, worst 0.86 s. Without a poster it is worse: Chrome counts a video's first frame.

## 0b · 2026-12-03 — Apps Studio ad slot, website-only ads, WhatsApp greeting, video covers (NOT pushed)

- **Migration 0337 owed** (`0337_ad_studio_slot.sql`). Until it runs, the Studio sheet shows only the team's links
  and nothing else changes. Probe after it runs: the `STUDIO` format and `studio_page` placement rows,
  `ad_platform_settings.studio_full_discount_percent`, the promotion row `5d0d1000-0337-4000-8000-000000000337`,
  `select ad_studio_occupancy()`, an `ad_creatives` insert with `media_type = 'link'`.
- **Not for sale until priced**: Admin → Ads → **Apps Studio** (spots taken, price per length, the % off All slots
  while the Studio is full).
- Studio = 5 spots (the STUDIO format's slot count): its own buyers first, then All-slots ads aimed at every page. A
  6th All-slots ad runs everywhere else. WhatsApp / Telegram / Facebook / Instagram / X links never show there
  (`lib/ads-platform/studio.ts`, SQL twin `ad_is_social_destination`).
- The sheet stays zero-bundle: `public/studio-ads.js` loads on intent (bump `?v=` in `lib/more-from-studio/studio-ads.ts`).
- Every WhatsApp chat ad link (wa.me/<number>, api.whatsapp.com/send) opens with "Hello <brand>, I'm from Frenzsave…".
- **Migration 0338 owed** (after 0337): `track_ad_events` accepts `interstitial_view` / reward events from ALL_SLOTS
  campaigns (they were refused as type_not_for_format, so a pair with an All-slots ad recorded one view).
- Same day: Telegram `t.me/c/<id>` resolves as a channel peer (was a bare string → always "can't see it"); the
  Download-complete pair's 2nd ad plays to its end, never auto-closes, then shows the advertiser card; ads follow
  what a device saves (`lib/ads-platform/interests.ts`, on-device only); Creator Lounge = Exclusive post/setup +
  Creator analytics; PWA launch holds the finished wordmark instead of a blank frame (sw.js rev line).
- apex `frenzsave.com` already 308s to `www` at Vercel; apex page views in GA come from PWAs installed on the apex
  origin (their service worker serves from cache). Not changed — moving them would sign those members out.

## 0a · 2026-11-03 — global payments: Paystack by country, crypto (USDT / USDC), wallet-paid Exclusive

- **Migrations owed, by hand, in order: 0319, 0320, then 0321** (after 0318). Until they run, the crypto and wallet-pay routes
  answer "arrives with the next update" and nothing else changes.
- **Paystack only in the admin's Paystack countries** (default NG): Admin → AI Plans → Payment routing → Paystack
  countries. Every checkout passes the edge country to the router. `lib/payments/paystack-countries.test.ts`.
- **Crypto deposits** (0319): Admin → Frenz Coin → **Crypto** — switch on, add OUR address per network (USDT TRON /
  BSC / Polygon / Ethereum, USDC BSC / Polygon / Ethereum / Solana), then check members' transactions there and approve.
  **Crypto withdrawals** (no migration): members pick coin + network + their address; admins send by hand and press
  "Mark sent" with the transaction hash in Admin → Frenz Coin → Withdrawals.
- **Exclusive paid from the wallet** (0320): "Pay from wallet" on the subscribe card, auto-renew from the wallet (on by
  default, per subscription in /account/subscriptions), "couldn't renew" push + email once per period.
- **AI plans and Pro / Business paid from the wallet** (0321): "Pay from wallet" in the AI plans sheet and on /pricing,
  auto-renew from the wallet, the switch on /account/plan and the AI credits card.
- **Not built yet:** a QR code on the crypto deposit
  screen; refunds of wallet-paid subscriptions back to the wallet (admin funds the wallet by hand meanwhile).
- **Owner decisions flagged:** no PIN for wallet subscription payments (as gifts); crypto regulatory position (Nigeria
  SEC rules for virtual-asset services). Full write-up: `docs/PAYMENTS.md` (the last four sections).

## 0 · Latest delta (2026-11-01 — uncommitted: the pre-commit build was stopped for low memory; build, budget-test, commit, then push only when the owner says)

- **NEXT SESSION (owner): Google sign-in with the existing Supabase project.**
- **Live landing 2026-11-02: Lighthouse mobile 98, FCP 1.1 s, LCP 1.1 s, CLS 0.05** (ssstwitter.com: 97 / 1.0 / 1.0).
  The 10 s LCP was the self-serve ad video under Batch download: first-screen ad slots now wait for the visitor's first
  scroll/tap/key (`features/monetization/first-interaction.ts`, in `LazyAdSurface`; `under_download` is lazy on both
  pages). ⛔ Owner rule: nothing may worsen LCP, FCP, performance or phone heat.
- **ExoClick is removed completely** (owner: never used). The VAST route Hilltop shares is `/api/ads/vast` (was
  `/api/ads/exoclick`); a stored ad row in an unknown format never serves; the generic timers from its admin tab moved to
  Ad moments. Guard: `lib/monetization/no-exoclick.test.ts`.
- **Liquid glass**: `.liquid-glass` system (globals.css) — Step 2; the bottom tab bar on it — Step 3 (spring press
  UNCHANGED per owner; one squish per tap); Step 4 = every shared glass class follows the recipe (blur 12 → 10 px on
  `.frenz-nav-glass`, no blur added anywhere). Open: owner never answered whether to remove the nav lens press-and-drag.
- **Bottom nav**: members see the member tabs from the first frame (pre-paint `html.frenz-member` from the sign-in
  cookie; both sets rendered until the member check answers).
- **Theme**: system by default in a browser, light by default in the installed app (`lib/theme/theme-mode-client.ts`
  + boot-splash THEME_JS — keep the two in step).
- Measured but NOT changed: next/font's generated fallback faces cost ~250 ms of the first layout; disabling them
  (`adjustFontFallback: false`) would cut it but adds layout shift at font swap — needs a CLS-neutral approach first.

- **The fast pages paint from CSS in their own HTML (2026-11-01, later; owner: "LCP below 2s, FCP below 1s … the whole
  app stylesheet should never load on landing").** Measured live: nothing painted until a 331 kB (52 kB brotli)
  render-blocking stylesheet arrived — a second request after the HTML. Now the landing, the downloader pages, the guest
  `/profile`, `/downloads` and `/u/<handle>` write ~14 kB brotli of first-paint CSS into the document
  (`<CriticalStyles>`, hoisted to <head>) and load their old full sheet after hydration (`<LateStylesheet>`), never
  blocking. The CSS is generated at the start of every `next build` by `scripts/critical-css.mjs` (run from
  next.config.ts; Vercel's buildCommand is `next build`) into `lib/perf/critical/<page>.ts`: one Tailwind compile, then each
  page keeps only rules naming classes its server-rendered files mention (`lib/perf/prune-css.mjs`; hand-written rules
  too — Tailwind never purged those). Order is never changed, so the late full sheet cascades exactly as before.
  **The group layouts `(marketing)` and `(app)` no longer import a stylesheet** — each section folder has a two-line
  layout importing `entry.css` / `app.css` (41 of them). A new section folder needs one: `lib/perf/css-entry.test.ts`
  fails on a page with no stylesheet. Guards: `lib/perf/critical-css.test.ts` (walk, pruning, wiring, no `@media`
  range syntax — the minifier wrote `(width>=380px)` until given targets, unreadable before iOS 16.4; the generated files
  are excluded from the walk — reading them back made the sheet grow every build, 90 → 103 kB).
- **Frenz AI + Wallpapers are two static glass cards side by side above Batch download** on the landing and
  `/downloads` (`features/downloads/tool-rows.tsx`; owner: "static and simple like the multi link card, no server or
  any weight"). The Tools section, the AI promotion (getAiPromo + media driver) and the rotating wallpapers
  (listWallpapers + RotatingWallpaperLayers + a preloaded up-to-1920 px photo) are gone from both pages — the admin's
  AI promo no longer shows there. Never a sparkle icon (the guard now also catches a local `SparkleIcon`).
- **Bottom nav under 380 px wide:** 10 px side margins, 6 px gap, 58 px profile circle, 11 px labels (owner: "feels a bit
  tight on small screen"); unchanged from 380 px up.

- **"The site opened as raw code" (owner screenshot 2026-11-01: `1:"$Sreact.fragment"`, `:HL[...]`):** that is Next's
  RSC payload (`text/x-component`) shown as the page. Cloudflare caches pages by URL and ignores `Vary: rsc`.
  ⚠ A middleware-level guard was tried (a8de374) and REVERTED: Next strips the `RSC` header and the `_rsc` query from
  the request BEFORE middleware (server/web/adapter.js, FLIGHT_HEADERS + stripInternalSearchParams), so middleware can
  never tell a payload fetch from a page load — and a guard keyed on anything else would loop. What protects: the
  worker (`public/sw/strategies.js`: a navigation answered with `text/x-component` is re-fetched, never cached; v31
  kept, rev line in sw.js) and the edge-header fix below. **The main trigger, caught live the same day:** the 2026-10-31 edge
  header (`Cloudflare-CDN-Cache-Control`, lib/perf/edge-cache.ts) went on EVERY request to `/` and the downloader
  pages — RSC payload fetches included — so when Cloudflare's 5-minute copy went stale and the next request was a
  payload fetch, Cloudflare refreshed the PAGE with the payload (`/` → `text/x-component`, `cf-cache-status: HIT`,
  `x-matched-path: /index.rsc`; Vercel itself served HTML). Now the header is sent only when the request has no `rsc`
  header and no `_rsc` query (`EDGE_CACHE_MISSING`, tested with Next's own `matchHas`). **Owner (Cloudflare):** add a Cache Rule "Bypass cache" when
  `any(http.request.headers["rsc"][*] == "1")` or the query contains `_rsc`, and set Browser Cache TTL → "Respect
  Existing Headers" — then no cache in front of the site can file a payload as a page.
- **Exclusive affiliate programme (migrations 0317 → 0318, apply by hand AFTER 0316):** owner spec + decisions D1–D7 (2026-11-01). Separate from the AI affiliate programme (nothing in it
  changed). Members apply at `/exclusive/affiliate` (anyone; Account → Affiliate programme); an admin approves in
  Admin → Monetization → **Exclusive affiliates**, which issues a permanent code: `/x/<code>` (own Exclusive) and
  `/x/<code>/<handle>` (creators who switched "Let affiliates promote your Exclusive" on). Last click wins for 30 days
  until the first paid purchase, then the (subscriber, creator) pair is the affiliate's for good. A trigger on
  `sub_purchases` writes ONE pending commission per eligible purchase (10% of price_cents by default, first purchase
  only, a bundle = one purchase) in the payment's transaction and never fails it; refunds / disputes / reversals
  reverse it (debt if already withdrawn), a won dispute restores it. After 14 days the 10-minute reconcile pays it
  into the affiliate's **SUB balance** (ledger kinds `affiliate_commission` / `affiliate_reversal`; `lifetime_cents`
  untouched) — withdrawn from `/exclusive/earnings` with the existing fees, creator or not. Every setting is in the
  admin panel (saved through the audited money-settings path). Before 0317/0318 run, the pages say the programme
  "arrives with the next update" and checkout is unaffected. Proof: `supabase/tests/0318_exclusive_affiliate.pglite.mjs`
  (117 checks, 9 mutants), `supabase/tests/xaff_concurrency.pg.mjs` (real Postgres, 2 mutants),
  `lib/exclusive-affiliate/*.test.ts`. Full write-up: `docs/SUB_MONETIZATION.md` → "Exclusive affiliate programme".
- **Exclusive earnings held 24 WORKING hours (migration 0316, apply by hand):** a new payment clears Mon–Fri, Lagos
  time (Fri 15:00 → Mon 15:00); Admin → Exclusive "Hold before withdrawable (working hours)", default 24, 0 = at once.
  Amounts unchanged. Until 0316 runs, payments stay withdrawable at once. Harness: `supabase/tests/0316_sub_working_hours.pglite.mjs`.
- **Exclusive upload "stuck" fix:** a piece with no progress for 45 s is resent (5 retries, then a real error); all
  videos share 4 streams; big videos are no longer copied into memory at pick (`features/sub/sub-upload.ts`).
- **Story settings (migration 0313, apply by hand on Supabase):** per-story audience (everyone / close friends =
  the author's favourite friends, green ring), "Hide story from", a replies rule (everyone / people you follow / off),
  default resharing. Settings → Stories (`/account/stories`), composer "Close friends" button, enforced in
  `lib/social/stories.ts`, `story_view_access` (SQL), the reply and reshare routes. Without 0313 applied the app
  behaves as before and a close-friends post is refused (never leaked). Harness: `supabase/tests/0313_story_settings.pglite.mjs`.
- **Overheating scan:** live blur removed from everything over a playing video, full-screen scrims and anything that
  scrolls (kept only on fixed/sticky bars + two owner asks); Reels letterbox is black (no blurred backdrop); the sound
  disc no longer spins; decorative loops are finite; the sound-effects AudioContext suspends when idle; presence
  re-renders are coalesced; at most 3 locked Exclusive clips decode at once. Guard: `features/ui/overheat-scan.test.ts`.
- **PWA launch:** iOS launch images are logo + wordmark only (no bar); the bar takes no layout space and continues on
  launch.html's clock in the app's BootSplash. Installs keep the old launch image until the app is re-added to the Home Screen.
- **Exclusive watermark** = `frenzsave.com/<creator>` link (was the viewer's @handle).
- **Admin:** Test types 14/14 live (component+a11y, Postgres integration, visual, cross-browser, load, chaos), secret
  scan + a11y gates automated, stale catalogue rows re-audited with real sources. Streaming backfill is the first card
  in Admin → Media (and in admin search: "streaming").

## 1 · Where things stand

| Area | State |
|---|---|
| **Self-serve ad platform** | Parts 1–7 shipped (engine, application, payments, serving through the shared slots, advertiser dashboard, and the admin side). Part 7 (0204) adds two tabs to Admin → Ads: **Campaigns** (review queue, live/paused, refunds owed, advertisers) and **Self-serve rules** (kill switch, advertiser controls, blocked links, prices, promotions). Slots and campaign lengths stay in Ad placements. Full write-up and Gap Ledgers: `docs/AD_PLATFORM.md`. |
| Payments | Paystack and Flutterwave, under one router (`lib/payments/router.ts`). Since 2026-10-27 Nigeria defaults to Paystack first and everywhere else to Flutterwave first; members may switch (routing v3). Bachs was removed on 2026-10-17. See `docs/PAYMENTS.md`. |
| Frenz AI credits | One wallet in CREDIT units (`ai_product_balances` / `ai_product_ledger`). Ads are **not** paid from credits. The balance has a withdrawable part (`withdrawable_cents`, 0187), and the rest is non-withdrawable. |
| Credit transfers | 0193 + **0199**: the sender chooses non-withdrawable or withdrawable. The amount and the fee come only from that kind, and the recipient receives the same kind. Cashing out still needs the recipient's own approval (0191). The credits page (`/ai/usage`) shows the two kinds apart. The AI and download credit strip keeps the total. Only the 7-argument function exists (`p_class`). 0202 re-applies its revoke/grant. |

| One experience | Since 2026-10-09 there is no Full Bleed / Downloader mode. The `frenz_mode` cookie, the switcher and the switch prompt are gone. Members' bottom nav: Home (`/downloads`), Feed (`/home`, the complete feed), History, Chats, Profile. Guests: Home, Earn (`/quests`), History, Support, Profile. Every tab has a label. |
| Download page + nav (2026-10-09) | The download page follows the improved reference (compact credits card counted in K/M, one-row Multi-Link card, 5-column platform grid with "+", static Frenz AI tile, Promote button docked beside the credits card). The bottom nav is a **floating glass pill** everywhere (14px side margins, max 560px, `--frenz-nav-gap` just above the home indicator); every surface reserves `--frenz-nav-clearance`. Members' Support moved into the profile menu footer beside the theme toggle. Measured cold entry (slow 4G, 4x CPU, local server): landing LCP ~1.3s, download page body ~1.2s — real TTFB and /downloads' server reads come on top. Inline layout scripts/styles ship comment-free (`lib/perf/inline-min.ts`). |
| Chat streaks | 0200 `conversation_streaks`, kept by a trigger on `messages`. A day counts when BOTH people sent a message (UTC). The flame shows beside a chat from 2 days. The streak left the site and app headers. Every streak celebration is the card-less `StreakFireBurst`. |

| Tokens / Credits | In the credits dashboard and the send sheet, the non-withdrawable part is **Tokens** (hexagon) and the withdrawable part is **Credits** (gem). Same unit. Earn and deposit screens keep the word "credits". |
| Deposited credits (0202) | A paid deposit now lands as **withdrawable** Credits, tracked in `deposited_cents`, and is spent earned-first. They can be sent (the deposited share stays deposited for the recipient) at `transfers.depositedFeePercent`, and withdrawn at `withdrawals.deposited` (its own rate and fee). Both are admin-editable. Deposits made before 0202 stay Tokens. ⚠️ Card deposits that can be cashed out carry chargeback and laundering risk: withdrawals stay admin-approved (0191) and paid out by hand. |
| Ads (0201, 0203) | A tapped paid ad opens its details in-page (`click` + `conversion`), and visiting is behind an external-link warning (`outbound`). The advertiser dashboard shows Conversions and Site visits. The HD and batch download gates take a paid reward video first (`hd_download_reward`, `batch_download_reward`), else the network's rewarded unit. Admins switch campaign lengths on or off in Ad placements. Stacked network units under the wallpaper button and between history periods rotate in one slot. |

| **2026-10-27 batch (local, uncommitted)** | **Cold entry:** the signed-in shell's first load lost the Supabase realtime client and framer-motion (the bell's stream, the Create sheet, the inbox chrome and the PIN gate now load on demand). The marketing group gets its own stylesheet, `app/entry.css`: `globals.css` compiled only for what the marketing tree reaches. Every other group imports `app/app.css`, and nothing imports `globals.css` directly (a direct import made Tailwind compile both with the entry config — caught on the build). The budget now measures page + layouts (`entryWeight`). **Message requests (0295):** a stranger's first message in a 1:1 chat is announced as a request by push/email (two switches, once per chat), never the content. **Frenz AI tile:** no purple gradient. **Gift Part 6 (0296):** 1–10 copies per send (atomic, each its own gift), an optional 200-character note, reveal, top-up route, **no PIN** (owner decision — see `docs/FRENZ_GIFT_COIN.md`). Migrations 0295 and 0296 are unrun. |

| **Session end 2026-10-28: open items** | (1) Migration **0300** (12 stickers from design/gallery.html) must be re-run from the latest file. It now first repairs the live gift_stickers text checks, which came from an earlier 0291 draft (regex repetition above 255 caused "invalid repetition count(s)"). (2) ~~Not done: the landing design across the other marketing pages~~ — done later on 2026-10-28 (see the next row). (3) CI's Build step failed intermittently on GitHub: the same commit passed in its twin run, and Vercel built it. (4) Light landing stylesheet: tailwind.entry.config.ts reads .cache/entry-css-content.txt (written by next.config.ts), so Vercel's cache can't go stale again. |
| **Session 2026-10-28 (later, local, not pushed)** | **Done:** item (2) above. The landing skin is now shared classes in `components/landing/landing-classes.ts` (`INK`, `PRIMARY_ACTION`, `SECONDARY_ACTION`, `NEU_RAISED/WELL/CHIP`) and is applied to features, pricing, advertise (+ rules), academy (+ school), the downloader pages (+ the Downloader's button) and the guest `/profile` (rewritten: black and white, violet only as an accent, sentence-case headings). **Fixes:** the bell's "See all" (the feed's glass header is `pointer-events-none`, so the open panel ignored taps), the feed's glass bar is `fixed` on phones (sticky was dragged by iOS overscroll), wallpapers (resized thumbnails when an upload has none, a 1170 px header instead of the original, the first row first, the full image warmed on touch and for the first row after load, the thumbnail under the viewer's image), and the reel's gift button moved from the rail into the comment composer beside the mic. **Admin dashboard lock + manual FC funding: migration 0301 (unrun)** — see below. |
| **Reels + verification designs (2026-10-28, local)** | **Reels** follow design/frenz-reels.html: a glass pill of tabs with a white sliding pill ("AI Reels" is plain text, no purple badge), glass Close and **Search** circles (the ••• sheet is in Share → More and on press-and-hold), a tray of creator (+follow) · heart · comment · save · share · spinning sound disc (`features/reels/viewer/design-rail.tsx`, CSS only), the Share sheet with Send gift, Repost, Chats, Copy link, Download, Story, More (`reel-share-sheet.tsx`), the name + outlined Follow, and a scrolling glass sound chip. **Reels use the heart, not Wow** (tray, double-tap burst, float, desktop sidebar, no reaction picker). The feed keeps Wow and its tray gift. The gift is also in the reel's comment composer beside the mic. **Verification** follows design/frenz-verification.html **without the ID document step**: intro → who you are (type, legal name, date of birth, country, company/publication, links) → selfie → review → payment (only when the tick is priced) → under review → verified. With the paid tick on, the details are a **draft** until paid, then go to review; approval starts the paid period ("30 days from approval"). The old one-tap paid card is used only to settle the return from checkout. **Migration 0302 (unrun)**: `verification_requests.date_of_birth`, `organization`. Until it runs, submitting answers "being updated" (503). ⚠️ Owner decision: a paid application that's **rejected** — refunds are by hand in the provider dashboard, like ads. **Also:** Gift Box shows the live FC ⇄ FGC rate both ways, plus the 2-coin example and the fee. The chat header uses the small cached avatar, and the page scroll resets when the keyboard closes (the PWA header slid under the clock). |
| **Comment video stickers (0303, unrun)** | Members make a **≤3-second, square, silent sticker from any video** (drag the square, slide to the 3 seconds) in the browser — `features/social/video-sticker-maker.tsx`, MediaRecorder on a 320 px canvas, MP4 where supported, else WebM, no server encoding — and it goes into their sticker library. Anyone can **save someone else's sticker** from a comment (the bookmark on it). A video sticker's id is `vs:<uuid>` in the emoji sticker's slots (`post_comments.sticker`, `user_stickers.sticker`). The clip is a `video_stickers` row (public read unless `hidden_at`, written only by `/api/stickers/video`, which checks both uploads are the member's own). The sticker panel is **inline in the comment sheet**, in the keyboard's space (max 45 % of the screen, vertical scroll), never a popover: ★ your stickers (Make, your clips, saved ones) and the emoji groups. Stickers play only while on screen. Until 0303 runs, making one answers "arrives with the next update" and comments show no video stickers. |
| **Owner fix list (2026-10-28, evening, local)** | **Migrations 0304 and 0305 are unrun** (after 0303). **0304 gifts on posts:** a gift from a feed post, reel or exclusive post is recorded ON the post (`gift_sends.post_id` / `sub_post_id`, `send_place_gift_batch`) and shows in its comments as the sticker with a gift badge (`gf:<gift id>` comment sticker / `sub_post_comments.gift_id`). It no longer needs a chat, so the creator's message setting no longer blocks it (that was the "You can't send gifts to this person" error; there was never a withdrawal check). Chat gifts stay in chat. **0305 blurred exclusive video:** the creator's browser records a 24 px blurred clip at publish (`lib/media/make-blur-clip.ts`); non-subscribers see it autoplay (discover cards, gallery tiles). A creator can send an exclusive post to chats; each viewer's card is gated server-side (`/api/sub/posts/[id]/preview`, subscriber → the real post). **Also:** decorated "Say thanks" message (`gift_thanks`), thread cache keyed by account (received gifts showed on the right after switching accounts), 1:1 gift names, GlassSheetShell no longer steals focus per keystroke (the PIN keyboard), Frenz Coin payout rail switch (Admin → Frenz Coin, Flutterwave by default), clearer "too soon" reject message (the 1-hour guard stays: it prevents paying twice), feed tabs reappear on scroll up, reel tray tightened without creator/follow, new Chats/Comment icons, gradient header Install, readable friends toast, gift sheet without the price rows, likes remembered across navigation (`lib/social/reaction-memory.ts`), Saved on the profile by default (owner only unless shared). |
| **Feed return lands, not glides (2026-10-28)** | `html` has `scroll-behavior: smooth`, so the return-to-your-post used to glide through every post above and load every card on the way. It now jumps (`behavior: "instant"`, lib/dom/scroll-anchor-restore.ts). |
| **Admin dashboard lock (0301, unrun)** | After sign-in, `/admin` asks for a **dashboard password** (its own) and then a **6-digit PIN**. Until both pass in that browser, every admin page redirects to `/admin/unlock` and every admin API answers 423 (`getAdminUser`/`requireAdminPage`/`requireAdminApi` in `lib/admin/require-admin.ts`; `getAdminIdentity` is the role-only check for the lock's own screens). Unlocked for 8 h. First setup is by an **emailed link**. **PIN reset:** the current + previous dashboard password (or the current one twice if never changed) → an emailed **link** (not a code) → `/admin/unlock/new-pin`. 5 failures lock (15 min, doubling, max 24 h) and end every session. **Manual FC funding:** Admin → Frenz Coin → Fund a wallet. Needs an unlocked dashboard, a fresh account password and the admin PIN for each funding. Capped at $1,000 per funding and $5,000 per admin per 24 h. Once per key, append-only (`admin_coin_fundings` + the ledger + the audit log). `adjust_coin_balance` is no longer callable by the service role. Tests: `supabase/tests/0301_admin_lock.pglite.mjs` (75 checks, 6 mutants all fail) and `lib/admin/lock.server.test.ts`. ⚠️ **Before running 0301:** the pepper is `ADMIN_LOCK_PEPPER`, else `FRENZ_COIN_PIN_PEPPER`. Set it once and never change it. Resend must deliver to the admin's address. Until 0301 runs, `/admin` is held at the lock screen (fail closed). **Known gap:** RLS policies that let an admin's own session write tables through `/rest/v1` (the `is_admin()` "admin all" policies) don't know about the lock. 0292 closed this for `settings`; the rest need the same treatment. |
| **Landing is React again (2026-10-28)** | The static HTML landing (app/route.ts, lib/landing-static, public/landing) is GONE (owner: "I only used HTML as an example"). `/` is `app/(marketing)/page.tsx` again, sharing DownloadPageCore with `/downloads`. The new design applies to the landing and download page surfaces only. Every function inside them (download box, result card, batch, ads) keeps its structure and changes skin only: the Download and Install buttons and the result card main button are ink (like Add friends). |
| **Payment provider by country (2026-10-27)** | Owner: Nigeria uses Paystack first for payments, deposits, plans and withdrawals, and members may switch. Elsewhere Flutterwave is first. Routing **version 3** (`lib/ai/credits/wallet-config.ts`): NG defaults to Paystack → Flutterwave, `other` to Flutterwave → Paystack. A table saved before (v2) has its NG Flutterwave-first rows read as Paystack-first. An admin save under v3 is kept as saved. Subs and the blue tick now take the member's `provider` switch too, like AI plans, site plans and top-ups. **Frenz Coin deposits (0299, unrun):** a Paystack rail (naira at the live rate, references `frenz_coin_dep_<uuid>`, webhook purpose `frenz_coin_deposit`, the same settle, hold and reversal), plus a "Pay with" choice on /wallet/deposit. **Coin withdrawals:** the destination bank's country picks the rail (`lib/rewards/payout-rail.ts`: NG/GH/ZA/KE → Paystack, beyond → Flutterwave). Every coin withdrawal today is to a Nigerian bank, so it is Paystack. Exclusive withdrawals keep the admin's payout provider. **Not built (owner decisions):** payouts into non-Nigerian banks in their own currency. That needs a per-country bank form, an approved payout rate per currency, and a Paystack account registered in Ghana/Kenya/South Africa (Paystack only pays out inside its account's own country). **Wallet numbers (0298, unrun):** assigned at sign-up by a trigger, plus a backfill for every existing account. |
| **Creator analytics rebuild (2026-10-27, local)** | `/account/analytics/*`: 10 screens (`features/creator-analytics/`), data in `lib/creator-analytics/server.ts`, aggregates and the new signals in migration 0297 (unrun). Gift sheet and Gift Box use the shared cache. "Publish to everyone" from Downloads now uses the feed's upload head start. |
| **Code-review fixes + link previews (2026-10-30)** | All 10 findings of the review of the AdSense/Exclusive/ads commits are fixed. **Owner actions:** (1) fill in who runs Frenzsave in `config/about.ts` — until a value is real, the About page leaves that line out (it used to print "[Company/owner name]"); (2) the worker's blur-clip endpoint now **refuses** every call when `WORKER_SECRET` is not set on the worker (503) — Vercel has it; confirm the Fly worker does (`fly secrets list`). **Link previews:** app-only routes still send people, Googlebot and AdSense to /login, but a chat app's preview fetcher (WhatsApp, X, iMessage, Telegram… — `lib/seo/link-preview-bots.ts`) gets a share card (`app/api/share-card`): a **profile link shows the person** (photo, name, bio, small card); a **reel/sound link shows only the content's own picture** (large card) and caption, never the creator's profile (owner: "like TikTok and Instagram"). robots.txt gives those fetchers their own group. Post pages set their own Twitter card (X used to show the site headline on every post), and a post with no caption previews as "Video on Frenzsave" (Photo / Audio / Post), never " · Frenzsave". Sign-in keeps the query (`/search?q=…`, `?ref=`). |
| **Sounds + AI credits for affiliates only (2026-10-30, night)** | **Migrations 0308 and 0309 are unrun** (run 0308 then 0309). **0308 sounds:** every new video reel gets "Original sound · @handle" (`lib/social/original-sound.ts`; own uploads only — never audio saved from another platform); an older reel gets one on the first tap of its sound ring (`/api/sounds/from-post/[postId]`). "Use this sound" REPLACES the reel's audio: the worker copies the picture and lays the (looped) sound under it (`server/services/sound-mix-service.ts`, `/api/internal/sounds/mix`, needs `WORKER_SECRET` and ffmpeg on the worker). `/sounds` rebuilt from `design/frenz-sounds.html` (tabs, chips, Sound of the week, Top charts, genres, mini player, Save → `sound_saves`, Upload). **AI credits (owner):** cashing out AI credits is for **approved affiliates only** (`lib/rewards/affiliate-status.ts`, server gate in `lib/rewards/withdrawals.ts`); the qualification application is closed (`/api/rewards/qualification` answers 410); "Tokens" is gone — one AI credits balance, plus Withdrawable for affiliates. **Owner action:** approve affiliates in Admin → Rewards → Affiliates (by @handle, at a rate; approval also approves their reward profile). Members who were qualified but aren't affiliates can no longer withdraw. **0309:** an affiliate earns on invitees' DEPOSITS SPENT ON AI (the deposited part of each settled AI charge) and on AI plans — no longer on top-ups or ads; a refunded charge earns nothing. Exclusive and Frenz Coin withdrawals are unchanged. |
| **Exclusive blur recipe 2 + grid links (2026-10-30, late)** | **Owner action: set `R2_PRIVATE_BUCKET=frenzsave-private` on the Railway worker and redeploy.** Without it the worker skips every clip ("storage not configured") — production read-only check: 8 of 10 locked video items had NO blurred clip (why they don't autoplay) and the worker had made 0. **Recipe 2** (`lib/sub/blur-clip-plan.ts`, `lib/media/make-blur-clip.ts`): detail still destroyed at 24 px (48 on Light), then enlarged 4× with a Gaussian blur and encoded at 24 fps — no visible blocks or stepping ("lagging low quality inside the blur"). Worker clips are stored under `sub-blur/v2/`; `CLIP_NEEDS_WORK_FILTER`/`lacksCurrentClip` treat any clip without that mark as needing a remake, so once the bucket is set the worker remakes every old/browser clip (old file deleted after the new one is saved). **Profile Exclusive grid:** the 5-minute private thumb links lapsed while the page stayed open (iPhone wake → "?" tiles); the grid now re-reads on return after 4 min and once on a failed tile. **Reels:** the caption's "Original sound · @handle" chip is removed (owner: the spinning ring is enough). Open: the ring opens the creator's profile for posts without an attached sound — there is no "original sound" page yet. |

### Owner, infrastructure (2026-10-27)
- Cloudflare proxies frenzsave.com in front of Vercel, and stamps `public, max-age=7200, must-revalidate` on the HTML. Measured: `/` and `/launch.html` answer `cf-cache-status: REVALIDATED`, so every visit waits on a round trip to Vercel (fra1).
- `docs/INFRASTRUCTURE.md` itself advises against Cloudflare in front of Vercel. Either set the DNS record to DNS-only, or add a Cache Rule that respects the origin's headers.
- This is a dashboard change, not code. It was not changed here.

### Live probes owed (production)

- **Frenz Gift Coin Part 5 (2026-10-27, local, not pushed, no migration):** the Gift Box at /wallet/gifts (received/sent history from each gift's snapshot, the Gift Coin balance, and converting to Frenz Coins for the usual withdrawal), a fix to the group gift bubble's wording, and the fix for the two full-suite SUB journey timeouts (incremental PGlite bridge sync, plus route modules loaded during setup). Full suite: 0 failures in two runs. Still to build: the rest of design/sticker-gifts.html (screens 1, 3–6) — see docs/FRENZ_GIFT_COIN.md Part 5.
- **Frenz Gift Coin Part 4.1 (2026-10-27, local, not pushed): `0294_gift_notifications.sql` still has to be run, after 0293.** It adds gift-received push and email, each with its own switch in Settings → Notifications → Sticker gifts (`notification_settings.gift_push` / `gift_email`, both on by default), and the `gift_notifications` outbox, written with the gift and dispatched after the response, with retries in the existing 10-minute reconcile cron. Probe after it runs: send a test gift between two test accounts and check `gift_notifications` shows push/email `sent` or `skipped` with a reason. Details: `docs/FRENZ_GIFT_COIN.md` Part 4.1.
- **Frenz Gift Coin Part 4 (2026-10-27, local, not pushed): `0293_frenz_gift_sends.sql` still has to be run, after 0292.** It adds sticker gifts in chat: `gift_sends`, the FGC gift ledger kinds, `gift_commission` fee income, `send_gift_with_pin` (PIN + gift in one transaction), lazy earnings release, the conservative chargeback guard and freeze, the admin `reverse_gift`, `messages_gift_guard` (no forged gift bubbles) and a `gift` PIN purpose. Gifting stays OFF until an admin saves rules in Admin → Frenz Coin → Gift Coin → Sticker gifting (proposed: 90 % / 10 %, 72 h hold). Probe after it runs: save the rules once, gift a sticker between two test accounts, check the recipient sees it as pending. Details: `docs/FRENZ_GIFT_COIN.md` Part 4.
- **Financial-settings lock (2026-10-27, local, not pushed): `0292_protect_financial_settings.sql` still has to be run, after 0291.** It closes a real bypass: the 0001 policy `settings admin all` let any administrator's own session rewrite the landing row (frenzGift, frenzCoin, frenzRewards) through `/rest/v1/settings`, with no validation and no audit. After 0292, administrators can only read `settings`, the API roles can't write it, and a trigger lets `landing.frenzGift` change only inside `save_frenz_gift_conversion`. Every app writer is the service role, so nothing legitimate changes. Probe after it runs: an admin-session PATCH of `settings` is refused, and the landing panel plus Gift Coin both still save. Details: `docs/FRENZ_GIFT_COIN.md` "Part 3 security follow-up".
- **Frenz Gift Coin Part 3 (2026-10-27, local, not pushed): `0291_frenz_gift_settings_stickers.sql` still has to be run, after 0290.** It adds `save_landing_settings` (setLandingSettings now writes through it, so no save can drop `frenzGift` or unknown keys; there is a fallback until it runs), `save_frenz_gift_conversion`, the restated rules check (minimum net), `gift_stickers` + `gift_sticker_revisions`, `admin_save_gift_sticker` and `gift_sticker_offer`. Admin → Frenz Coin → Gift Coin / Stickers. Probe after it runs: save the landing panel and confirm `frenzGift` is still there, then save Gift Coin rules once and see version 1. Details: `docs/FRENZ_GIFT_COIN.md` Part 3.
- **Frenz Gift Coin Part 2 (2026-10-27, local, not pushed): `0290_frenz_gift_coin_conversion.sql` still has to be run, after 0284.** It adds the FGC wallet (product `frenz_gift`, currency FGC), the FC ↔ FGC conversion engine (`convert_fgc`), `fgc_conversions`, `adjust_gift_balance` and `POST /api/gift/convert`. It ships with NO rules: every conversion answers `config_missing` until Part 3 saves `frenzGift.conversion`. After it runs, probe `fgc_conversions`, `convert_fgc(...)` returning `config_missing` with null rules, and `platform_fee_ledger` accepting `fc_to_fgc_conversion_fee`. Full write-up, arithmetic, arbitrage proof and the Part 3 contract: `docs/FRENZ_GIFT_COIN.md`.
- **Frenz Exclusive (the private post), 2026-10-16 — Parts 1–8 done and PUSHED, not pushed (owner: no push until Part 8).** Part 1 audit: `docs/FRENZ_EXCLUSIVE_PART1_AUDIT.md`. Part 2 (`docs/SUB_MONETIZATION.md` "Frenz Exclusive Part 2"): checkout-race fix (30-min abandon grace + SQL recovery of app-assigned failures), retryable refund/dispute webhook, `/sub/return` safeNext + rate limit, UUID guards, `refund_due` for a payment after removal, exclusive reporting + admin review/takedown, upload byte check, `/api/sub/*` in the API registry. **Migration 0247 to run** (`0247_sub_settlement_hardening.sql`, after 0227/0239; works without 0239). Probe after it runs: `sub_purchases.failure_source`, a `refund_due` status accepted, `reports` accepting `sub_post`, `sub_posts.moderated_at`, `sub_post_comments.hidden_at`. Still unverified from here: 0237–0239 applied, `R2_PRIVATE_BUCKET` set, Paystack refund/dispute webhook events subscribed. Part 3 (2026-10-16, local): hidden posts (0248 `sub_posts.audience`), the Exclusive feed at /exclusive (`/api/sub/feed`), locked previews from followed creators — **migration 0248 to run after 0247**; probe `sub_posts.audience` and `sub_posts_feed_idx`. Part 4 (2026-10-16, local, `f5c57cf`): one subscription card per Exclusive tab (price + fee, renew, active, unavailable), `subTabFor` moved to `lib/sub/profile.ts`, studio compose→preview with discard confirmation, creator audience chips, caption edit, taken-down posts shown to the creator only. No migration. Part 5 (2026-10-16, local): subscriber management — `/account/subscriptions` (state, access until, renew via the existing checkout, cancel at period end, resume, payments + server-rendered receipts), `leave()` on a paid subscription now keeps access to the paid end, checkout refuses a second purchase while paid up beyond the last 3 days, the creator's paged "Paid subscribers" view in Members, renewal/expiry reminders (3 d, 1 d, ended) inside the 10-min ai-reconcile run, deduped per period. **Migration 0250 to run after 0249** (`0250_sub_membership_lifecycle.sql`); probe `creator_memberships.cancel_period` and `sub_membership_reminders`. Details: `docs/SUB_MONETIZATION.md` "Frenz Exclusive Part 5". Part 6 (2026-10-16, local): favourite creators (a `favourite_creators` Social Circle; `/exclusive/favourites`), member alert choices for new posts and announcements, the creator's Notifications panel, subscriber announcements on `creator_notes`, and one bounded idempotent fan-out for announcements and private-post alerts (claimed per recipient, eligibility re-read at send). Fixed: the membership page served every note to free members. **Migration 0251 to run after 0250**; probe `creator_notes.audience` and `sub_fanout_jobs`. Part 7 (2026-10-16, local): creator `/exclusive/earnings` (balances from sub_balances, 7/30/90-day analytics aggregated in SQL, currencies kept apart, keyset ledger, withdraw via the existing sheet), admin overview/search/Exclusive moderation in Rewards → SUB, conditional moderation transitions with reasons in the audit log, fan-out concurrency capped at 20. **Migration 0252 to run after 0251.** Part 8 (2026-10-16): integration audit — fixed a suspended creator's private media staying reachable by id (hasActiveSub now refuses a suspended creator or viewer); full findings and production verification steps in `docs/SUB_MONETIZATION.md` "Frenz Exclusive Part 8". Also this session: native-iOS `.ex-*` glass (earnings/admin), visitor profile hero = owner's layout (no views), profile tray in the bottom-nav glass, History VAST ad = skippable story ad, Monetag direct link opens a new tab, ad likes +1 on tap. **Next session (owner): minor touches + message typing push notifications.** Same session also (all local): `cb14ca6` ad rail on the CTA, `2998750` Monetag Multitag switch, `5aa7aee` banner video plays to its end + 15 s upload cap, `a3dacf4` ad links open a new tab, `1a78ea4` ad likes ×10 + guests like per visit (**migration 0249**), `9fd2c1b` video ads muted by default and paused under the History player. **Migrations owed in order: 0247, 0248, 0249, 0250, 0251, 0252.** Production builds were stopped twice for low memory (machine ~2 GB free): page-weight budgets for Parts 3–4 are unverified — run `npm run build` then `npx vitest run lib/perf/budget.test.ts` on a machine with ≥5 GB free. Nothing pushed (owner: no push until Part 8).
- **TikTok downloads default to HD again (2026-10-16):** TikTok answers its own page route with a challenge page (production served TikWM for every link tried; the same from a home connection; yt-dlp 2026.08.19 lists the same ceiling: H.264 576p, HEVC 720p). TikWM's HD tier is first now: an iPhone gets it as-is with no conversion; other devices wait for an H.264 conversion (~1.5x the clip length on 2 threads); a failed conversion falls back to the 576p copy. Metadata cache v7. Facebook still defaults to HD. The Instagram and YouTube links tried answered "can't be served" — not looked into yet.
- **/home 389,545 B -> 291,986 B (2026-10-16):** three code splits (the SDK uses the lazy Supabase client; Trending Reels loads the Reels engine on tap; story sheets on open). /home is under the 300 kB signed-in entry ceiling with /downloads; `lib/perf/budget.test.ts` names each split.
- **Friend requests stay shown after leaving a page (2026-10-16):** the router keeps pages 6 h (`next.config` staleTimes); every friendship change now calls `router.refresh()`, the suggestions chip forgets the person in this tab, and the server moves both people's 60 s suggestions cache. Check on the phone: add from a profile and from People you may know, leave, come back.
- **Monetag direct link (2026-10-16, `lib/monetization/direct-link.ts`):** Admin → Monetization → Monetag → Direct link: paste the URL (`https://uplcm.com/4/11476379`), choose the spots (wallpaper viewer’s Download area, the download result card’s media preview) and the chance a tap opens it (default 50%), switch it on and Save. Needs the Monetag master switch on. A tap at a spot opens the link in a new tab at random, at most once per visit per spot, and the tap’s own action still happens. Free plan only. Stored in the `monetization` settings row, so there is no migration. Ships off.
- **Railway build (2026-10-15):** the Docker build ran out of JavaScript heap (Node's ~2 GB default) during webpack. Reproduced from a clean checkout; the commit before that day's work failed the same way, so it is the app's size, not one change. Fixed with `NODE_OPTIONS=--max-old-space-size=4096` in the Dockerfile's builder stage plus `experimental.webpackMemoryOptimizations` (peak ~4.9 GB across the build's processes). If Railway's builder has less than ~5 GB of memory, the build is killed instead. Check the next Railway build log.
- **New deploys no longer reload the app on entry, resume or back-swipe (2026-10-15):** the version check only remembers a new build. The next tap on an in-app link loads its destination as a full page and brings it in (`lib/pwa/deferred-update.ts`, `register-sw.tsx`). Verified on a production build in Chromium: no reload on entry or resume with a new build live, and tap/back/forward stay client-side otherwise. ⚠️ Locally, stop every old `next start` before testing. A stale server on the port serves the previous build's HTML, and its 404'd chunks make every link a full load.

- **Whole-page translation (2026-10-15, docs/GLOBALIZATION_PLATFORM.md "Whole-page translation"):** needs `ANTHROPIC_API_KEY` (already set for moderation) and Upstash for the shared cache. Optional: `TRANSLATE_MODEL`, `RATE_LIMIT_TRANSLATE_PER_MIN`. Pick a language on the phone and check that a few pages, a sheet and a toast change, and that English restores them.

- **0242 is taken by `0242_ad_pricing_delivery_admin…`** (written in the owner's local checkout, not yet pushed). The History viewer and brand-name migrations were renumbered 0243 and 0244 on 2026-10-15 so the two never share a number. 0242 was committed locally on 2026-10-15 as the owner left it, plus one change: its views price applies 0246's discount when 0246 exists.
- **0246 (views volume discounts + full-screen ad likes/views/shares, 2026-10-15):** column `ad_platform_settings.views_volume_discounts` (default 50K 5%, 100K 10%, 200K 15%, 300K 20%, 500K 25%, 1M 30%, edited in Admin → Advertising Pricing & Delivery → Volume discounts); tables `ad_campaign_reactions` (who liked/shared: `u:<member>` or `v:<anonymous visitor id>`, no browser access) and `ad_campaign_engagement` (counts, the advertiser reads their own under RLS); functions `ad_views_discount_percent`, `ad_react`, `ad_engagement` (service role) and re-created `ad_views_price_for` + `ad_catalog`. Works with or without 0242, run before or after it (PGlite-tested in all three orders, plus a mutant). Until it runs: no discount, and full-screen ads show the rail without counts. The ad's views are impressions × `stats_multiplier`, the same figure as the advertiser's dashboard.
- **0244 (each ad shows its own application's brand, 2026-10-15):** column `ad_campaigns.brand_name` (backfilled from the account's current name, so nothing on screen changes) and the re-created `ad_serving_snapshot` (sponsor = the campaign's brand, else `advertisers.display_name`). Run after 0243. Until it runs, ads keep showing the account's name and submit logs a warning.
- **0243 (History viewer full-screen ad, 2026-10-14, docs/AD_PLATFORM.md "History viewer full-screen ad"):** one `ad_placements` row `history_story` (INTERSTITIAL, page `history`). Insert-only. Not for sale until an admin prices it. The site code works before and after it runs.

- **0240 (views-based campaigns, 2026-10-12, docs/AD_PLATFORM.md Part 9):** columns `ad_platform_settings.views_*`, `ad_placements.views_enabled/views_rate_per_1000_minor`, `ad_durations.views_enabled`, `ad_campaigns.pricing_model/target_views`, status `completed`; table `ad_campaign_delivery`; functions `ad_views_price_for`, `ad_views_capacity`, `ad_views_credit`, `ad_views_fulfil`, `ad_views_deadline(s)`, `ad_views_claim_notices` (service role only). Views pricing ships **off** (`views_enabled=false`) — the admin turns it on. The advertiser wizard step to choose views is the next part. **0238 + 0239 were NOT live when probed 2026-10-12** (private-post alerts, likes, comments).
- **0241 (slot availability + alerts + "ends soon", docs/AD_PLATFORM.md Part 10):** run AFTER 0240. Table `ad_slot_waitlist`; columns `ad_campaign_delivery.deadline_notified_at`, `ad_campaigns.expiry_notified_for`; functions `ad_slot_availability` (anon may read), `ad_slot_waitlist_due`, `ad_views_deadline_notices`, `ad_expiring_notices` (service role). The wizard and server fail open without it.
- **My ads (was Promote), 2026-10-15:** a glass pill with the megaphone and "My ads", opening /advertise/campaigns, in the /downloads top bar and the landing header. The violet disc in the /downloads hero is gone. Install, My ads and the bell fit the bar from 375 px (measured with a replica on the production CSS). Below that, in a browser tab, Install leaves this bar.
- **Watermarked downloads (2026-10-15):** the worker now encodes at most 720p on the shorter side (720p and below unchanged, never upscaled). On a 20 s test clip, 1080p went from 20.1 s / 15.8 MB to 15.1 s / 4.9 MB. The worker must be redeployed for this. The browser side says "Downloading… n%", and on iOS, when the long wait has used up the tap, the toast asks for one more tap ("Your video is ready. Save") instead of opening Safari's file page.
- **Ad videos (2026-10-12):** every ad video now goes to the worker first (480p MP4 + JPEG cover); Stream only if the worker is unreachable. The worker must be redeployed for it to take effect.

  - 2026-10-09: an "All live ×10" switch in the Campaigns toolbar sets every live campaign at once (each still through `admin_set_ad_stats_boost`, each audited).
- **0213 (advertiser removes a campaign from their list):** column `ad_campaigns.advertiser_hidden_at`, and `ad_my_summary` re-created so campaign COUNTS leave hidden ones out (lifetime figures and spend still include them). Drafts/unpaid → cancelled through `transition_ad_campaign`; expired/rejected/cancelled → hidden only, never deleted. Live, paused and paying campaigns can't be removed. Before 0213 runs the list still loads (it retries without the filter) and Remove on a finished campaign says it isn't available yet.
- **Part 10 (2026-10-09):** selective prefetch of the full-screen paid moments (`features/ads-platform/serve/moment-warm.ts` — one still image per likely moment, from memory, never a video, never on Save-Data/2G; the moment shows the ad it warmed); the PIN auto-lock idle stamp now ticks only while visible (a hidden tab used to keep it "active" forever); the media carousel buffers neighbour videos only when not saving data. Timers/realtime audited: every recurring timer is visibility-gated, the wallet channel is ref-counted, no polling loops. Media through our functions stays bounded (`MEDIA_PROXY_MAX_BYTES`).
- **SEO system (2026-10-09):** public, static explainers at `/frenz-ai` (hub + 5 live tools + Kling + 2 tutorials) and `/advertise/{pricing,banner-ads,video-ads,campaign-guide}`, all from `lib/seo/guides.ts` (tests: `lib/seo/guides.test.ts`). The `/ai` TOOLS are unchanged — still noindex/Disallow. `/advertise` and `/advertise/rules` added to the sitemap; sitemap dates are real (guide `updated`, blog post date) rather than the build time. `/frenz-ai` is excluded from the middleware matcher (no session work on a static page). Search Console steps: `docs/SEO_LAUNCH.md`. Kling 4.0 is described only as announced; Character Replace (retired) is never offered..

### Open from 2026-10-10 (start here next session)

1. **Landing cold entry — PROFILED 2026-10-10 (later session); no landing-specific
   blocker exists.** Harness (Playwright, iPhone 13, 4× CPU, 1.6 Mbps / 150 ms,
   local `next start`, `/api/app-version` mocked), 15 interleaved cold runs:
   `/` FCP median 2.08 s vs `/tiktok-video-downloader` 2.44 s — the "0.5 s vs
   1.8–3.2 s" gap does not reproduce. The CPU trace shows what precedes first
   paint on EVERY page (even `/terms`): the first style+layout pass, ~300–600 ms
   at 4×, of which ~175 ms is `FontCache::CreateFontPlatformData` (Chromium on
   WINDOWS loading 13 system font files) plus text shaping. That cost is the
   test machine's, not an iPhone's, and it makes local FCP swing 1.3–3.2 s run
   to run. Tried and REVERTED: per-section `content-visibility` on the landing
   (n=10 injected: FCP −300 ms; n=15 on a real build: +230 ms — inside the
   noise, so it did not ship). The shared stylesheet is 395 KB raw / 58 KB gz
   and the landing uses 12 % of it — a candidate if a REAL-device trace (Safari
   Web Inspector on the iPhone) ever points at style. Don't re-run the Windows
   harness expecting a different answer.
   ⚠️ Locally, mock `/api/app-version` (`{}`) — without `VERCEL_GIT_COMMIT_SHA`
   the 4 s version check reloads the page. Run nothing else on the machine
   while measuring: concurrent vitest/builds doubled the numbers once.
2. **First History tap — FIXED 2026-10-10.** Cause (traced): the nav's
   `/history` warm-up was issued LAST, after every visible tab and link had
   viewport-prefetched its own route + JS, plus ~410 KB of Google scripts; the
   History page chunk started downloading 6.5 s after the tap. Now History is
   warmed the moment the nav mounts and the other tabs warm after `load`
   (`features/app-shell/warm-routes.ts`). Tap at 5 s: median 5.6 s → ~2.1–2.6 s
   (n=6 before, n=25 after); tap before hydration ≈ 1 s (a full page load);
   tap once warmed 0.1–0.4 s. Rare 10–19 s stalls (2 of 37 runs) showed zero
   requests in flight — consistent with local HTTP/1.1's 6-connection cap, not
   seen on HTTP/2; re-check on the phone. Still open: the Frenz AI tile
   (`/ai`, `/features`) viewport-prefetches on purpose (owner, 2026-09-09) and
   still competes; the Google ad/analytics scripts cost another ~1.8 s of the
   tap (measured by blocking them) — an owner decision, revenue.
3. **Cloudflare Stream storage is FULL** (`413`, code `10011`). Since
   2026-10-10 an ad video Stream refuses goes to the WORKER, which compresses it
   to 480p (short edge; 1080p 20 MB → 0.35 MB measured) with ffmpeg and
   publishes it from Supabase Storage (`server/services/ad-video-transcode.ts`,
   `app/api/internal/ads/transcode`). The worker must be REDEPLOYED with this
   code for it to work. With no worker, an MP4/WebM ≤ 50 MB is served as
   uploaded; anything else still gets "try again". Reels already keep playing
   their MP4 without a Stream copy. Freeing Stream storage is still the owner's
   call in the Cloudflare dashboard.
4. **Migrations 0214–0225 are all applied in production. 0226 (Professional Network, Part 12) and `0227_sub_monetization.sql` (SUB — paid subscriptions in money, subscriber-only posts, SUB withdrawals, financial audit log; Part 13 — see docs/SUB_MONETIZATION.md and docs/BILLING.md) are new and NOT yet run, in that order. **Also run `0228_follower_daily_account_delete.sql` — a live bug fix, independent of the others and safe to run first: since 0217 no member with a follower could delete their account (the follow-delete trigger wrote a stat row for the account being deleted and its foreign key refused the whole deletion; reproduced in PGlite and on production test accounts 2026-10-11).** 0227 was renamed from `0227_creator_memberships.sql` and rewritten before it ever ran (credit-billed memberships were replaced by SUB). Owner infra for SUB: (a) a PRIVATE R2 bucket (no public access, no custom domain) and `R2_PRIVATE_BUCKET` set on Vercel — without it subscriber-only uploads are refused, never stored publicly; (b) Paystack: Transfers enabled, an NGN balance, "OTP for transfers" off, and webhook events `transfer.success`, `transfer.failed`, `transfer.reversed`, `refund.processed`, `charge.dispute.create` added (same URL).** (probed live 2026-10-11, including the effects of 0224 and 0225: constraints refuse bad values, the presence history trigger logs and skips auto-away, lists nest to four levels and refuse cycles, rule owners are stamped). History of the list, in
   order. 0223 = Relationship Intelligence (Feature 19 Part 8). 0222 = Friend Profiles (Feature 19 Part 7). 0221 = People You May Know feedback (Feature 19 Part 6). 0219 = the admin "×10 for all live" switch now STANDS (new live campaigns inherit ×10 via a trigger) — after running it, press "×10 all live" once so the switch is recorded. 0220 = Contact Discovery (Feature 19 Part 5, docs/FEATURE_19_SOCIAL_GRAPH.md): keyed e-mail hashes, privacy, the daily cap, and the "contacts" follow source. 0218 = admin funding alerts (a trigger queues every successful payment;
   push + email to admins via lib/admin/funding-alerts.ts) and weekly AI prizes
   (ai_weekly_awards; 50/30/20 credits for the top 3 who spent >500 that week,
   paid by the 10-minute reconcile cron the day after a week closes). 0215 raises the public `ad-creatives` bucket to 200 MB; 0216 is Friend
   Requests (ignores, request privacy, source); 0217 is the follow platform and
   circles (follow policy + requests, follower_daily, circle kinds/icons/palette,
   and a NEW follows insert policy that enforces approval in the database).
   Each PGlite-tested twice + a mutant; code works before and after each.
5. **Verify on the owner's iPhone:** the bottom nav after minimising
   (`lib/pwa/resume-viewport.ts`) and chat avatars instant on entry (SW v26) —
   neither can be reproduced in desktop Chromium. History's top half painting
   on cold entry is CONFIRMED locally (first frame at 1.52 s shows header,
   search, filters and nav).
6. **Ad card (2026-10-10):** the paid card now takes the creative's own ratio
   inside 320 × 500 (`cardMediaBox`), with Sponsored · headline · description ·
   Visit under it. Ad images were being CROPPED by Supabase's renderer (width
   only defaults to `cover` and keeps the original height) — fixed with
   `resize=contain`. The top strip asks for an image 32–40 px tall and has no
   description field.
7. **Feature 19 (Friends, Followers, Social Graph) — Parts 1–10 and 12–17 built (Part 11 skipped by the owner) — Feature 19 is complete. Parts up to 13 were pushed 2026-10-11 (→5910533) and 0226–0228 applied; Parts 14–17 with 0229–0232 were pushed 2026-10-11 (probe them live). Open owner decision: Feature 18 creator "Reputation" ranks use followers and views, which Part 16 forbids — rename or retire them. SUB uploads need `R2_PRIVATE_BUCKET` set on Vercel. Next session: notification features.** The
   governing doc is `docs/FEATURE_19_SOCIAL_GRAPH.md` (architecture, decisions and
   a Gap Ledger per part). Part 1 already existed as Feature 18 Part 17. Planned,
   with reasons in the doc: SUB auto-renewal, close-friends-only stories
   and posts, favourite/VIP feed priority, contact sync, admin spam review.
8. **History crash fixed 2026-10-10:** the grid mounted a <video> per ad tile
   (19 at once with 60 items); tiles now hold media only near the viewport. One
   full-screen dialog at a time (`lib/ui/modal-open.ts`).

Rules learned 2026-10-10: **no www → apex redirect** (sign-in cookies live on
the host where sign-in began; the redirect bounced admin login — removed in
f05e323). **Push only when the owner says so** — every deploy shows "new
version available" on every open device. After a push, check `npx vercel ls`
shows the new deploy **Ready** (cb8cb60's deploy was silently Canceled).

This container's network policy blocks `frenzsave.com` and `*.supabase.co`, so these
were not probed live from here. Probe each object after the push:

- **0198:** table `ad_campaign_extensions`; functions `ad_swap_creative`, `ad_edit_creative_details`, `ad_advertiser_pause`, `ad_price_for`, `ad_campaign_quote`, `ad_extension_quote`, `ad_apply_extension`, `ad_my_summary`, `ad_my_payments`; creative status `staged`. The full list is in `docs/AD_PLATFORM.md` (Part 6 files).
- **0201:** `ad_campaign_daily_stats.conversions` / `outbounds` (`.select("conversions, outbounds").limit(1)`), and `track_ad_events` accepting `conversion`.
- **0202:** `ai_product_balances.deposited_cents`, the `ai_product_balances_deposited_clamp` trigger, and a test deposit landing as withdrawable + deposited.
- **0203:** `ad_placements` rows `hd_download_reward` and `batch_download_reward`.
- **0200:** `conversation_streaks` (`.select("conversation_id").limit(1)`) and the `bump_conversation_streak_trg` trigger. Send a message in a test chat from both sides and read the row back.
- **0206 (Part 8):** tables `ad_risk_flags`, `ad_invalid_daily`, `ad_ingest_counters`, `ad_private_settings` (one row); `ad_events.ip_hash/qualifying/risk_reasons/client_ts`; stats `invalid_impressions/invalid_clicks/invalid_other/load_failures`; `select public.ad_traffic_rules()` as the service role; `track_ad_events` still callable by anon. Then open Admin → Ads → Traffic & safety. Optional env: `GOOGLE_SAFE_BROWSING_API_KEY` (reputation). Content moderation uses the existing `ANTHROPIC_API_KEY`. The hourly cron needs the `CRON_SECRET` Actions secret.
- **0204:** columns `ad_campaigns.refund_status` / `refund_owed_minor`; functions `admin_moderate_ad_campaign`, `admin_set_ad_refund`, `admin_set_advertiser_status`, `ad_refund_owed`; and the re-created `activate_ad_campaign` (call it with role `advertiser` and expect `not_permitted`). Open Admin → Ads → Campaigns and check that it loads.
- **0199:** `credit_transfers.credit_class` (`.select("credit_class").limit(1)`). Also call the 7-argument `transfer_credits` through the service role with a bad kind and expect `{ok:false, reason:"invalid"}`.

### Ad platform: owner decisions still open

0. **Part 7 refund rule (my default, please confirm).** When a paid campaign
   is rejected or removed, the full amount is owed if it never ran. If it ran,
   the unused share of its paid time is owed, rounded down. Refunds are sent
   in the Paystack/Bachs dashboard and then marked in the admin. Nothing is
   paid out automatically.

1. **Reward ads on AI saves.** The `ai_video_save_reward` placement exists
   because the ad brief asks for it, but it conflicts with the earlier
   standing rule "no reward ads for AI, ever". If kept, it must **never gate**
   a save: no ad available means the save proceeds.
2. **Does pausing extend a campaign's end date?** Today it does not.
3. **The example brand in ad previews** is Frenz AI. Real third-party brands
   were declined, because they would read as that company advertising here.
4. **Refunds are issued in the provider dashboards for now.** An admin refund
   button is planned.

### Ad platform: to go live

See "To go live" in `docs/AD_PLATFORM.md`:

- Set prices in `ad_pricing_plans`. None are seeded, so nothing is for sale.
- Set `applications_open = true` in `ad_platform_settings`.
- ~~Bachs key permissions / webhook events~~ — obsolete: Bachs was removed on
  2026-10-17. Instead: revoke the Bachs key and delete its webhook in the Bachs
  dashboard, and reconcile the 5 pending Bachs attempts (docs/PAYMENTS.md →
  "Bachs removed").

## 2 · How to verify ad-platform SQL without a database

The owner RUNS migrations by hand, in order, after a push (corrected
2026-10-09 - they do not auto-apply). Check which number production is on
before assuming a feature's table exists: as of 2026-10-09 production is at
**0199**, and 0200-0206 are on main waiting to be run, in order. A broken
migration still costs a production fix, so before pushing, execute new SQL in **PGlite**
(`npm i @electric-sql/pglite` in a scratch folder, not in this repo):

- stub `auth.users`, `auth.uid()` (reading `request.jwt.claim.sub`),
  `storage.buckets`, `profiles` + `is_admin()`, `touch_content_updated_at()`
  and the `ai_topup_attempts` / `ai_product_*` tables;
- run each migration **twice** (idempotency);
- test RLS with `set role authenticated` plus `set_config('request.jwt.claim.sub', …)`;
- mutate a guard and confirm a check fails (teeth).

After pushing, **probe every new object live** (each table, column, function
and bucket), not just one.

## 3 · Hard laws learned the hard way (do not relearn them)

- **Migration runner:** it splits on `;` even inside quoted strings, so never
  put `;` in a SQL string literal (`lib/platform/migration-strings.test.ts`
  enforces this). Put every `$$` function or DO block **last**; plain DDL
  after one has silently not applied. A head-count on a missing table answers
  `error: null`, so probe with `.select("col").limit(1)`.
- **Cost:**
  - Nothing may cost money while idle: no `setInterval` fetches, no Realtime
    unless truly needed.
  - Global answers get a CDN bucket (`lib/net/cdn-bucket.ts`) instead of
    per-visitor functions.
  - Browser analytics and ad events go straight to Postgres RPCs, not Vercel.
  - `next build` never runs vitest.
  - `force-dynamic` only where a request truly needs it.
- **Performance:** the 2-second cold-entry budget is enforced by
  `lib/perf/budget.test.ts`, including a 370 kB per-route ceiling. Lazy-load
  anything not needed at first paint; admin tabs included.
- **Money:**
  - Webhooks are the authority, and a browser return proves nothing.
  - Every effect is idempotent on our own reference.
  - A provider is followed by another only after a **refusal**, never after
    an uncertain outcome.
  - An idempotency key must be stable per business operation, never minted
    per call.
- **New SQL function:** it is executable by the browser until you
  `revoke … from public, anon, authenticated`.
- **Admin check in RLS:** use `(select public.is_admin())`, never
  `public.is_admin()` per row.
- **New table:** catalogue it in `lib/platform/data-domains.ts` **and**
  `lib/portability/tables.ts`, or the orphan tests fail.
- **Uploads:** they must hold `beginCriticalActivity()`, or a deploy's
  service-worker reload kills them mid-transfer.
- **Fixed overlays:** portal any `fixed` overlay.
- **Header offset:** the site header is fixed, so marketing pages offset
  content with `pt-[calc(var(--frenz-safe-top)+…)]`.
- **CI gates:** run all four (`typecheck`, `lint`, `test` after `build`,
  `build`). Chain them with `&&`. Piping through `tail` hides exit codes.
- **Process:** commit only, and push when the owner says. Screenshot every
  finished page and section at 390 px and 320 px, and send them.

## 4 · Commits of this hand-off

- Part 1: `02cbc1d`
- Part 2: `8ea15b9`
- Admin Bachs field fix: `9b2a010`
- Part 3: see `git log --grep "ads"`
- Parts 5–6: `773f297`, `f50266c`, `075ee4e`. Slots groundwork: `c950db3`
- Credit kinds on transfers (0199): see `git log --grep "credit kind"`
