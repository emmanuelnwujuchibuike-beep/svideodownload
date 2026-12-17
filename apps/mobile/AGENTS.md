# AGENTS.md — the Frenz native app

Read the repo's `AGENTS.md` and `docs/HANDOFF.md` first; their rules apply here too
(truth rule, no fabricated numbers, tests with teeth, Conventional Commits).
`README.md` in this folder is the app's current state.

## Rules for this app

- Reuse, don't copy: the SDK is `@frenzsave/sdk` (→ `lib/sdk`) and colours come from
  `@frenzsave/design-tokens` (→ `lib/platform/design-tokens.ts`) through `src/theme`.
  No hex values in screens.
- Only `EXPO_PUBLIC_` values that are safe to publish. Never a service-role key or secret.
- Sessions live in SecureStore (`src/lib/secure-storage.ts`), never AsyncStorage.
- A placeholder says it is one. No sample posts, users or numbers.
- Never add Exclusive, admin or advertiser purchasing. Never send third-party links to a
  downloader, a WebView or the website (guideline 5.2.3).
- Before using a route from the app, confirm it accepts `Authorization: Bearer`.

## Expo has changed — do not trust your training data

Read the `expo` major version in `package.json`, then the matching docs at
`https://docs.expo.dev/versions/v<major>.0.0/` and https://docs.expo.dev/llms.txt.
Use `npx expo install` for packages (`EXPO_OFFLINE=1` where api.expo.dev is blocked).
Never create or edit `ios/` or `android/` by hand; use `app.json` and config plugins.

## Before you commit

```bash
npm run typecheck && npm run lint && npm test
```
