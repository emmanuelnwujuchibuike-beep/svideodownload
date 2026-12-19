# Frenz — native app (Phase 0 foundation)

Expo + React Native app for iOS and Android, inside the FrenzSave repo. It uses the
website's backend, Supabase project, accounts, SDK and design tokens; nothing is
duplicated.

| | |
|---|---|
| Location | `apps/mobile` |
| Expo SDK | 58 (`expo ~58.1.4`) |
| React Native | 0.88.2 · React 19.3 |
| Language | TypeScript strict + `noUncheckedIndexedAccess` |
| Navigation | Expo Router 58, routes in `src/app/` (typed routes on) |
| iOS bundle ID | `com.frenzsave.app` |
| Android package | `com.frenzsave.app` |
| Name / slug / scheme | Frenz / `frenz` / `frenz://` |

## How it connects to the website's code

- **SDK** — `@frenzsave/sdk` is an alias (tsconfig paths + Metro watchFolders) for
  `../../lib/sdk`. Not a copy: one client, one contract. Only `index.ts`,
  `client.ts` and `types.ts` are used (`browser.ts` is web-only).
- **Design tokens** — `@frenzsave/design-tokens` → `../../lib/platform/design-tokens.ts`.
  `src/theme/palette.ts` turns the HSL channels into React Native colours, light and dark.
- **Auth** — the same Supabase project, public anon key only. The session is kept in
  the Keychain/Keystore (`expo-secure-store`, chunked because sessions exceed 2 KB) and
  sent as `Authorization: Bearer` to `/api/v1/app/*` (`lib/api/authenticate.ts`).
- The website's `tsconfig.json` and `vitest.config.ts` exclude `apps/`, so the website's
  checks never need this app's packages.

## Design

Follows the website's Frenz designs (`design/*.dc.html`): Bricolage Grotesque for
display headlines, Sora for headings, Hanken Grotesk for body (bundled through
`@expo-google-fonts`), the blue → violet primary button, the violet/magenta band behind
screen tops, white cards with the lilac hairline, violet icon chips and gradient feature
tiles. Components: `src/components/ui.tsx`. Placeholders are designed empty states
marked "Coming soon" — never sample posts or people.

## Liquid Glass (owner requirement)

- **Bottom navigation** is the system tab bar (`NativeTabs`, `src/app/(tabs)/_layout.tsx`). On
  iOS 26 iOS draws it in Liquid Glass and shrinks it while scrolling down. Android uses the
  Material bottom bar; the web preview uses JS tabs (`_layout.web.tsx`).
- **Back navigation** is the system navigation bar, transparent on iOS so iOS 26 draws the
  back button as Liquid Glass with content scrolling under it. Older iOS gets the blurred bar.
- **Floating controls** (Settings, Wallpaper, upload) use `GlassSurface` / `GlassButton`
  (`src/components/Glass.tsx`, `expo-glass-effect`): real glass on iOS 26, a solid fill of
  the same shape on older iOS, Android, web, or when Reduce Transparency is on.
- Seeing real glass needs an iPhone on iOS 26 or later. Some iOS 26 bar features need the app
  built with Xcode 26+ (EAS builds use current Xcode).

## Setup

```bash
cd apps/mobile
npm install
cp .env.example .env.local   # fill in the public values (same as NEXT_PUBLIC_SUPABASE_*)
npm start                    # Expo dev server + QR code
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`.

Note: `npx expo install` needs `api.expo.dev`. Where that host is blocked, prefix
`EXPO_OFFLINE=1` (versions come from the installed `expo` package instead).

## Testing on a phone

- **Expo Go** (App Store / Play Store): run `npm start`, then scan the QR code with the
  iPhone Camera app (Android: inside Expo Go). Phone and computer on the same Wi-Fi, or
  `npm start -- --tunnel`.
- Works in Expo Go: navigation, theme, email sign-in, the Me screen, Scan & Rewatch's
  paste box and media picker, Google sign-in (opens a browser session).
- Needs a **development build** (`npx eas-cli@latest build --profile development`):
  Sign in with Apple's native sheet with your own bundle ID, push notifications,
  in-app purchases, and any future native module that Expo Go doesn't bundle.
- A real iPhone build or TestFlight needs an Apple Developer account. Builds run on
  Expo's servers (EAS), so no Mac is needed.

## What works (Phase 0)

- App launch; five tabs (Home, Explore, Create, Messages, Profile); stack screens for
  Sign in, Settings, Scan & Rewatch, Wallpapers.
- Light / dark / system appearance, remembered on the device.
- Supabase email sign-in and registration, secure session persistence, sign-out that
  never waits on the network.
- **Me screen** (Profile tab): `GET /api/v1/app/me` through the SDK with the Bearer token;
  loading, signed-out, missing-config, expired-session and error states. No sample data.
- Scan & Rewatch: heading, description, Wallpaper button, paste box + upload button.
  See "Scan & Rewatch" below for what the paste box does.
- Verified here: typecheck, lint, 21 unit tests, and the iOS, Android and web bundles all
  build. Not verified here: a live sign-in against production (this build machine can't
  reach frenzsave.com or Supabase), and an iOS Simulator run (no Mac).

## Pending (structured, not live)

| Item | What's needed |
|---|---|
| Google sign-in | Add `frenz://auth/callback` to Supabase → Authentication → URL Configuration → Redirect URLs, then set `EXPO_PUBLIC_AUTH_GOOGLE=1`. |
| Sign in with Apple | Enable the Apple provider in Supabase with `com.frenzsave.app` as a client ID, an Apple Developer account, then `EXPO_PUBLIC_AUTH_APPLE=1`. **Required by guideline 4.8 before submission**, because Google sign-in is offered. |
| Explore, Add friends, Search | Built (2026-12-18), three pages like the website. **Explore** (tab): a glass search field that opens Search, a sideways rail of people around you (`/api/people/suggestions?filter=nearby`; when nobody near you is on Frenz it shows general recommendations and says so), trending videos in two columns. **Add friends** (`/friends`): search people, friend requests (accept / decline), People you may know; no post grid. **Search** (`/search`): people and posts, keyboard up on open. Not yet: opening another member's profile from a card. |
| Messages | Built (2026-12-18): Liquid Glass header buttons and search field, a hairline between chats, Message settings (gear), a chat options sheet (theme, disappearing messages, search, starred, mute, members, block, report, delete), inbox search, All / Unread / Groups / Requests, Archived, pin / mute / archive / delete, new chat and new group; in a chat: reactions, replies, edit, unsend, pin, star, forward, polls, typing, Online, search, starred, group members and roles. Not yet in the app: sending photos, videos, voice notes, stickers and GIFs, chat themes and wallpapers, gifts and credits, Secret chats (end-to-end encrypted, open on the website), stories in chat. |
| Wallet and gifts | Built (2026-12-18). **Wallet** opens from your Profile (a glass card with both balances), not from the menu: Frenz Coins and Gift Coins, hide/show, Convert between them (the server prices it again; a changed rate is refused), Activity, Gifts received and sent. A plain note says it isn't a bank account. **No Send, no deposit, no withdraw in the app**: coins go to people as gifts. **Gift** (chat "+" and options, and someone's profile): stickers, 1–10, a note, "are you sure?" with skip-for-a-week; gift bubbles show the sticker, count and note. |
| Other people's profiles | Built (2026-12-18), `/u/[handle]` over `GET /api/v1/app/people/[handle]` (the website's privacy rules: nothing for blocked/suspended/missing, card only for private). Add friend, Message, Gift, Block, Report. Opened from Explore, Add friends, Search and a chat's options. |
| Create | Built (2026-12-18), on the website's own routes: the Create tab is the website's "+" sheet (Save Video → Scan & Rewatch, Create Post, Create Reel, Story; Go Live is "coming soon" on both). **Post**: up to 20 photos and videos from the library or camera, uploading the moment they're picked (big videos in 8 MB pieces, a failed file can be retried), remove and reorder, caption with caption ideas, audience, schedule (up to 30 days), allow comments / saving / remix; publishes once through `/api/compose/*`. **Reel**: one video up to 100 MB, caption (3000 characters / 250 words). **Story**: one photo or video, caption, "Your story" or "Close friends". A video's first frame becomes its cover (`expo-video-thumbnails`). Not yet in the app: the photo editor and filters, story studio templates, sounds on reels, people tags, location, GIFs, polls and link blocks on posts, resuming a draft started elsewhere, Go Live (doesn't exist on the website either). |
| Wallpapers | Placeholder screen, clearly labelled. |
| Scan & Rewatch saving | Frenz links: needs a Bearer-capable route that resolves a post's own media. Own uploads: picked and previewed only; nothing is uploaded yet. |
| Profile and Settings | Built (2026-12-18): Edit profile (photo and cover from the library or camera, or removed; name, username, bio, status, website, mood, accent, who sees the profile, country / city / who sees the place); "Edit cover" on the profile; Settings → Online status, Privacy (every row of the website's privacy editor plus the comment word filter), Notifications (channels, categories, quiet hours, smart delivery, digest, lock screen), Sessions and devices, Change password (with the emailed code when needed), Your data (download) and account deletion (30-day grace, money blockers listed). Not yet in the app: Private History, passkeys and two-step sign-in, profile video and avatar identity, the profile appearance and modules editors, offerings, admin (website only, by design). |
| App icon / splash | Made from `public/icon-1024.png`; a dedicated splash design is still to do. |
| Payments | Not started (by design). |

## Backend: which routes native can call today

609 API routes; 39 resolve the user from a Bearer token (`getSessionUser` / `getRequestUser`),
the rest read the cookie only. For the next screens:

| Area | Routes | Bearer today |
|---|---|---|
| Me, feed, devices, sessions, security | `/api/v1/app/*` | yes (the native contract) |
| Feed actions | `/api/posts/*` | 6 of 19 |
| Create | `/api/compose/*`, `POST /api/stories`, `/api/uploads/presign` | yes (2026-12-18; `composeRoute` resolves cookie or Bearer) |
| Reels | `/api/v1/app/feed?format=reel` | yes (the app reads Reels through the native feed) |
| Chat | `/api/messages/*`, `/api/conversations/*` | all 25 (2026-12-18; guarded by `app/api/messages/native-chat-actions.server.test.ts`) |
| Profile | `/api/profile`, `/details`, `/location` | 3 of 8 (2026-12-18); appearance, credentials, modules, offerings, versions are cookie-only |
| AI | `/api/ai/*` | 0 of 62 |
| Gifts | `/api/gift/*` | 0 of 5 |
| History | `/api/history` | 0 of 1 |
| Account settings | `/api/account/delete`, `/export`, `/api/privacy`, `/api/notification-settings`, `/api/presence-status`, `/api/stories/settings` … | yes (2026-12-18; guarded by `app/api/account/native-account-routes.server.test.ts`) |
| Report / block | `/api/report`, `/api/block/[id]` | block yes, report no |

Per feature: list its routes, switch only those to `getSessionUser(request)` (cookie
still works for the website), and add a test for each changed route.

## App Store / Play findings (checked against the current guidelines, Dec 2026)

- **5.2.3 (third-party downloading)** — an app may not let people save, convert or download
  media from third-party sources (YouTube, SoundCloud, Vimeo…) without the source's
  explicit authorization. Google Play's intellectual-property policy bans the same, and
  Play has removed apps for downloading YouTube videos. So Scan & Rewatch does **not**
  send third-party links anywhere; it says plainly that it can't save them (tested in
  `link-check.test.ts`). The website's downloader is untouched. This limit cannot be
  worked around with wording or a WebView.
- **3.1.1 / 3.1.3(b)** — Frenz Coins, AI credits, Pro/Business and gifts sold in the iOS app
  must use in-app purchase. Things bought on the website can unlock in the app only if the
  same items are also sold through IAP in the app. Korapay and crypto must not appear in
  the iOS purchase flow.
  **Owner decision, 2026-12-18:** top-ups in the app go through the Bachs hosted checkout
  (Wallet → Add Frenz Coins), not IAP. That goes against this guideline and can get a build
  rejected or the app pulled; the risk was flagged and the owner chose it. If review objects,
  switch Frenz Coin deposits off in Admin (that hides the button) or hide it on iOS only.
  Bank-transfer top-ups (the Bachs virtual account) and the gift-card store follow the same decision. The store sells
  codes used outside the app, which 3.1.3(e) allows without IAP.
- **3.1.5** — crypto deposits/withdrawals in the iOS app are restricted (wallets only from
  organization accounts, exchanges only where licensed). Keep them website-only.
- **3.2.1(vii)** — person-to-person gifts can skip IAP only if 100 % goes to the receiver;
  a gift with a platform fee or tied to digital content must use IAP. Frenz gifts carry a
  commission today, so on iOS they would need IAP.
- **1.2** — needs filtering, reporting, blocking and published contact info. The app reports
  posts, comments, chats and profiles, blocks from a profile or chat, and asks for the
  Community Guidelines (zero tolerance) at sign-in; the guidelines live in Settings.
- **Generative AI (1.1, 1.2, 5.1.2(i))** — Frenz AI on iPhone is free only (the server refuses
  paid AI from the iPhone app), asks before sending anything to Anthropic or Kling, screens
  prompts, and labels results. What to tell App Review: `docs/APP_REVIEW_NOTES.md`.
- **4.2** — the app must be more than a repackaged website; native screens (not WebViews)
  meet that once Phase 1 features are real.
- **4.8** — Sign in with Apple (or an equivalent) is required since Google sign-in is offered.
- **5.1.1(v)** — account deletion must be available inside the app.
- **5.3** — quests and rewards that work like contests need official rules in the app, the
  developer as sponsor, and a statement that Apple isn't involved.
- ATT is needed only if the app tracks across other companies' apps (ad networks); none in
  Phase 0. Privacy labels must list Supabase auth data and anything added later.
- Approval is never guaranteed; these are the known conflicts to resolve before submitting.

## Exclusions (never in this app)

Exclusive (posts, subscriptions, creator features, affiliate programme), the admin
dashboard, advertiser campaign purchasing. No routes, tabs, links or IAP for them.
