# Frenz Financial Ecosystem 2.0 — audit, compliance matrix and plan

Branch `claude/epic-lovelace-71qyg1` (not merged). Written 2026-12-19 before any further financial change, as the brief's
Phase 1 asks. Status words: **live** (on main today), **built** (on this branch, tested, not deployed), **planned**
(not built), **review** (a compliance or owner decision is needed first).

## 1. How money enters, moves and leaves today (main)

There are FIVE money systems, not one. They share sign-in (Supabase auth) and nothing else.

| System | Where it lives | In | Moves | Out |
|---|---|---|---|---|
| **Frenz Coin (FC)** | `ai_product_balances` / `ai_product_ledger`, product `frenz_coin` (0279+). 1 FC = 1 US cent. | BACHs hosted checkout and BACHs bank transfer (0357), Korapay (Africa), crypto (0319), Paystack/Flutterwave (retired, old rows still settle), admin funding (0324) | member→member transfers (`transfer_coins`, fees), FC↔Gift Coin conversion (0290), gifts | **purchases** (`pay_with_coins` 0347: AI credits, blue tick, ads; `buy_plan_with_coins` 0321: AI Pro/Max, Pro/Business; `pay_sub_with_coins` 0320: Exclusive; store 0351/0358), **withdrawals** (bank via Korapay, crypto) |
| **AI credits** | same tables, product `character_replace` | packs bought with a provider or with FC | transfers between members (Tokens / Credits classes, 0202) | spent on AI jobs; the "Credits" class (rewards + paid deposits) is **withdrawable** through the rewards withdrawal (`request_credit_withdrawal`) |
| **Gift Coin (FGC)** | product `frenz_gift` (0290+) | gifts received, FC→FGC conversion | — | FGC→FC conversion |
| **Exclusive Sub** | `sub_purchases`, `sub_balances`, `sub_ledger` (0227+) | website checkout through **BACHs** (`openBachsSub`), and FC (0320) | creator earnings held, then released | **creator withdrawals** (`request_sub_withdrawal`, `/api/sub/withdraw`) |
| **Plans** | `ai_subscriptions` (AI Pro/Max), `subscriptions` (FrenzSave Pro/Business) | provider checkout or FC | — | — |

Every movement is a ledger row with an idempotency reference, written by a `security definer` SQL function with the
wallet row locked (0278 financial safety, 0279 `coin_wallet_guard`). Balances equal the sum of their ledger; the
PGlite suites in `supabase/tests` prove it.

**The Marketplace** (0351 codes, 0358 airtime/data/bills) is paid from the **Frenz Coin balance**, not by BACHs at
checkout. BACHs funds the coin balance (and the supplier float).

**Ads** are paid by Korapay (Africa), by FC (`ad_campaign`), or by credits/trial (`ad_campaigns.payment_method`). The
website labels every ad (`features/ads-platform/serve/*`). **The native app shows no ads today.**

**The iPhone app** (`apps/mobile`) today: Add Frenz Coins through the BACHs checkout (`AddCoinsSheet`), BACHs bank
transfer details, gifts, the store, Exclusive (Inquire only, no price on iPhone), AI (free only on iPhone, `lib/ai/ios-rule.ts`).

## 2. What is preserved (nothing below is removed)

- Every deposit rail, every existing balance and ledger row, every in-flight withdrawal.
- **Frenz Coin withdrawals** for web-funded coins (bank and crypto), with their PIN, limits and admin approval.
- AI-credit transfers and reward withdrawals; Gift Coin; the Marketplace and its suppliers; the ad platform and its
  advertiser dashboard; Exclusive Sub's BACHs checkout, earnings and withdrawals.

## 3. What this branch changes (built)

| Change | Where | Proof |
|---|---|---|
| Apple-funded coins are a separate classification on the coin row (`apple_restricted_cents`) with transaction-level provenance (`source: apple_iap` on every grant, `apple_iap_transactions`). They are never withdrawn, sent, converted to FGC or spent on top-ups, physical goods or unclassified codes. Enforced **in the database** (deferred trigger `coin_apple_settle` + ledger guard), not by hiding buttons. | `0362_apple_iap.sql` | `supabase/tests/0362_apple_iap.pglite.mjs` (real coin functions; 6 mutants, all fail) |
| **Q1** — an iPhone purchase is paid from Apple-bought (and promotional) coins only, never web-funded ones: `pay_with_coins_ios`, `buy_plan_with_coins_ios`, `store_reserve_order_ios` mark the transaction, and the ledger guard takes the price from the restricted parts or refuses (`apple_coins_insufficient`). Routes pass `inApp` from the `X-Client: ios` header. Renewing a plan from the wallet is not switched on from iPhone. | `0362`, `lib/coin/pay-with-coins.ts`, `lib/plans/wallet-plans.ts`, AI credits / plans / blue tick / ads / store routes | PGlite ("web-funded coins never pay on iPhone") + route source checks (`lib/apple/transactions.test.ts`) |
| **Q3** — promotional coins: `promo_cents` + `grant_promo_coins(user, cents, source, reference)` (once per reference, audit-logged, service role only). Never expire, never withdrawn, sent, converted or spent on Marketplace; spent after web coins and before Apple coins. | `0362` | PGlite (promo section) |
| **Q4** — Apple-bought coins pay for a store code only when the catalogue classes it `digital_voucher` (`store_products.ios_class`, set in Admin → Digital services; default `review`). The class is stamped on the ledger row from the catalogue, never from the caller. In the iPhone app only `digital_voucher` codes are sold. | `0362`, `/api/store/orders`, admin product editor | PGlite (spoofed class refused) + route source check |
| A refunded order gives back the Apple / promotional part it was paid with (`coin_restricted_spends`), so a refund never turns restricted coins into withdrawable ones. | `0362` | PGlite + `no-restore` mutant |
| Web-funded coins keep every use, withdrawals included. | same | same test ("web-funded coins still withdraw") |
| Exclusive Sub is never paid in FC (owner confirmed, Q2). The route answers with the reason; members with coin renewal on are told once to renew on the website; subscriptions already paid run to their end. | `0362` guard, `lib/sub/wallet-pay.ts`, `/api/sub/wallet-pay` | PGlite + `lib/sub/wallet-pay.server.test.ts` |
| Apple StoreKit 2 server side: signed transactions verified against Apple Root CA G3 (pinned by fingerprint, marker OIDs, ES256), coin packs and AI plans from the admin's product list, App Store Server Notifications V2 (renewal, expiry, refund, revoke), one grant per transaction id. | `lib/apple/*`, `/api/apple/{transactions,notifications,products}` | `lib/apple/*.test.ts` (a real chain made per run) |
| One eligibility engine and the five categories, with `iosCoins` per product (`apple_only` / `any`). | `lib/sdk/payments.ts`, `lib/payments/eligibility.ts` | `lib/sdk/payments.test.ts` (with a teeth case) |
| Server-side platform refusals on routes the apps reach (coin top-up outside Apple on iPhone, card ads on iPhone, gifts on iPhone until Apple-funded Gift Coin exists). | coin deposits, bank-transfer, gift send, ads payment | route-guard test |
| An AI plan billed by Apple can't be doubled by a web/coin plan, and isn't "managed" through Paystack. | plan routes | — |

## 4. Balance classifications

| Class | How it is held | Withdrawable | Sendable | Spends on |
|---|---|---|---|---|
| Web-funded FC | `balance − pending − apple_restricted − promo` | yes (existing rules) | yes | everything FC pays for, except in-app items in the iPhone app |
| Apple-funded FC | `apple_restricted_cents`, grant rows `source: apple_iap` | **never** | never | in-app products (AI, plans, ads, blue tick) and `digital_voucher` codes; the only coins an iPhone purchase draws |
| Promotional FC | `promo_cents`, grant rows `source: promo` + `promo_source` | never | never | in-app products only; never expires |
| Pending FC | `pending_cents` (deposit hold) | no | no | — |
| Held FC | `held_cents` (withdrawal in progress) | — | — | — |

Spend order outside the iPhone app: web-funded → promotional → Apple-funded. In the iPhone app: promotional → Apple-funded,
never web-funded. `coin_restricted_spends` records which purchase used how much of each restricted part.

The classes are columns kept by the same SQL functions that write the ledger, and each one is re-derivable from the
ledger (`source` / `metadata.purpose` / `metadata.funding` on every row). **Planned:** an admin reconciliation report
that recomputes every class from the ledger and lists any wallet that disagrees, and an admin screen for promotional
grants (the database function exists; nothing grants promotional coins yet).

## 5. App Store compliance matrix

Guidelines: 3.1.1 (IAP for digital content, features, in-app currency, digital gift cards and vouchers, digital gifts to
creators), 3.1.2 (subscriptions), 3.1.3(b) (multiplatform: content bought elsewhere may be used if also sold in the app),
3.1.3(a)/(c)/(d)/(g) (reader apps, enterprise, person-to-person services, free stand-alone apps — **none applies to
Frenz**), 3.1.3(e) and 3.1.5(a) (goods and services used outside the app must NOT use IAP), 2.5.18 (ads).

| Product | Consumed | iPhone payment | Exception | Status |
|---|---|---|---|---|
| Frenz Coin pack | in Frenz | **Apple IAP consumable** only | — | built (server); app planned |
| AI credits / generation | in Frenz | FC, Apple-funded only (Q1) | — | built (database + route) |
| AI Pro / AI Max | in Frenz | **Apple auto-renewable subscription**, or one period in FC | — | built (server) |
| FrenzSave Pro / Business | in Frenz | FC, Apple-funded only (Q1); Apple subscription **planned** (needs App Store products) | — | review: add subscription products |
| Blue tick | in Frenz | FC, Apple-funded only (Q1) | — | built (database + route) |
| Ad Campaign (placements inside Frenz) | in Frenz | FC, Apple-funded only (Q1) — never card on iPhone | the ad-management exception does **not** apply (Frenz is multi-purpose) | built (database + route) |
| Gifts to creators | in Frenz | **not in the iPhone app yet**: gifts are sent in Gift Coin, converted from FC, and Apple-funded FC is never converted (creator earnings are withdrawable). 3.1.1 allows IAP-funded gifts, so this is a build gap, not a rule | — | planned: Apple-funded Gift Coin |
| Exclusive Sub | in Frenz | **not sold in the app**, no link out | — | built |
| Exclusive withdrawals | — | not in the iPhone app | — | unchanged |
| FC withdrawals | — | web-funded only (database) | — | built |
| Marketplace: see §6 | | | | |

Regional exceptions (US storefront link-outs, EU/Korea/Japan alternative payments) are **not** used anywhere.

## 6. Marketplace payment eligibility matrix

From the real product types (`store_products.category` 0351; `store_orders.service` 0358) and the new per-product
`store_products.ios_class` (0362, set in Admin → Digital services, default `review`):

| Product class | What is bought | Used | iPhone | Web / Android | Confidence |
|---|---|---|---|---|---|
| Airtime top-up | mobile credit on a phone line (DT One) | outside the app (telecom service) | web-funded FC (owner, Q1); never Apple-funded FC, never IAP (3.1.5(a)) | FC | high |
| Data bundle | mobile data on a phone line | outside (telecom) | same as airtime | FC | high |
| Bill payment | electricity, TV, etc. | outside (real-world service) | same | FC | high |
| Digital gift card (Netflix, YouTube Music, Spotify, gaming) — `ios_class = digital_voucher` | a voucher redeemable for digital content | outside Frenz | **Apple-funded FC only** (owner, Q4) | FC | **needs App Review confirmation** |
| Physical retail voucher — `ios_class = physical` | a voucher for goods or a shop | outside | not sold in the iPhone app yet (no class-specific path) | FC | review |
| Anything unclassified — `ios_class = review` | — | — | **not sold** in the iPhone app (brief: flag, don't enable) | FC | — |

## 7. Owner decisions (answered 2026-12-19)

1. **Coins inside the iPhone app → "Apple-bought coins only".** In the iPhone app, in-app purchases (AI, plans, ads,
   blue tick) draw only Apple-bought (and promotional) coins. Website coins still work on the website and Android, and
   for airtime / data / bills in the iPhone app. Built (§3).
2. **Exclusive → confirmed: never paid in Frenz Coin.** Built.
3. **Promotional coins → never expire.** Never withdrawn or sent; in-app products only. Built (database; no admin
   screen grants them yet).
4. **Digital gift cards on iPhone → Apple-bought coins pay.** Codes classed `digital_voucher` are sold in the iPhone app
   and paid only with Apple-bought coins. Needs App Review confirmation before submission; until an admin classes a
   product, none is sold there.

## 8. Plan (remaining)

1. ~~§7 rules in the database~~ (done). Admin screen for promotional grants; Apple-funded Gift Coin for gifts on iPhone.
2. ~~Marketplace `ios_class` + route refusal~~ (done).
3. Coin history: category, type, funding source, reference on every row (API + website + app).
4. iPhone app: StoreKit 2 (`expo-iap`, a native build), Get Coins sheet, restore, transaction listener, `Frenz.storekit`
   for local testing, Apple coins shown as not withdrawable, ads in the app only with Sponsored label + report.
5. Admin: Frenz Coin finance (issued, spent by category, provider breakdown incl. Apple, refunds, withdrawable separate),
   Exclusive finance and advertising finance extended in their existing pages.
6. Reconciliation report; registries (`data-domains`, `api-registry`); HANDOFF.

## 9. What needs Apple

| Needs | Items |
|---|---|
| Nothing (works now) | engine, database rules, server verification code, tests, local `.storekit` testing in Xcode |
| Apple Developer membership | a development build with StoreKit, Sandbox testers, TestFlight |
| App Store Connect | the products (ids in Admin → Frenz Coin → Apple), prices, the Server Notifications URL `/api/apple/notifications`, App Review notes |
| Environment | `APPLE_IAP_ENABLED=1` (off until the above), optional `APPLE_IAP_SANDBOX=off` |
