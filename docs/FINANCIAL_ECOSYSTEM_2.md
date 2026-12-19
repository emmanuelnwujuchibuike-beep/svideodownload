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
| Apple-funded coins are a separate classification on the coin row (`apple_restricted_cents`) with transaction-level provenance (`source: apple_iap` on every ledger row, `apple_iap_transactions`). They are never withdrawn, sent, converted to FGC or spent on Marketplace goods, and are spent last. Enforced **in the database** (deferred trigger `coin_apple_settle`), not by hiding buttons. | `0362_apple_iap.sql` | `supabase/tests/0362_apple_iap.pglite.mjs` (real coin functions; 3 mutants all fail) |
| Web-funded coins keep every use, withdrawals included. | same | same test ("web-funded coins still withdraw") |
| Exclusive Sub is never paid in FC ("Never convert Frenz Coin into Exclusive Sub balance"). The route answers with the reason; members with coin renewal on are told once to renew on the website; subscriptions already paid run to their end. | `0362` guard, `lib/sub/wallet-pay.ts`, `/api/sub/wallet-pay` | PGlite + vitest |
| Apple StoreKit 2 server side: signed transactions verified against Apple Root CA G3 (pinned by fingerprint, marker OIDs, ES256), coin packs and AI plans from the admin's product list, App Store Server Notifications V2 (renewal, expiry, refund, revoke), one grant per transaction id. | `lib/apple/*`, `/api/apple/{transactions,notifications,products}` | `lib/apple/*.test.ts` (a real chain made per run) |
| One eligibility engine and the five categories. | `lib/sdk/payments.ts`, `lib/payments/eligibility.ts` | `lib/sdk/payments.test.ts` (with a teeth case) |
| Server-side platform refusals on routes the apps reach (coin top-up outside Apple on iPhone, card ads on iPhone). | coin deposits, bank-transfer, gift send, ads payment | route-guard test |
| An AI plan billed by Apple can't be doubled by a web/coin plan, and isn't "managed" through Paystack. | plan routes | — |

## 4. Balance classifications

| Class | How it is held | Withdrawable | Sendable | Spends on |
|---|---|---|---|---|
| Web-funded FC | `balance − pending − apple_restricted` | yes (existing rules) | yes | everything FC pays for |
| Apple-funded FC | `apple_restricted_cents`, every row `source: apple_iap` | **never** | never | in-app products only (AI, plans, ads, gifts, blue tick) |
| Promotional FC | **planned**: `promo_cents` + `coin_promo_grants` (source, expiry) | never | never | owner decides (§7 Q3) |
| Pending FC | `pending_cents` (deposit hold) | no | no | — |
| Held FC | `held_cents` (withdrawal in progress) | — | — | — |

The classes are columns kept by the same SQL functions that write the ledger, and each one is re-derivable from the
ledger (`source` / `metadata.purpose` on every row). **Planned:** an admin reconciliation report that recomputes
every class from the ledger and lists any wallet that disagrees.

## 5. App Store compliance matrix

Guidelines: 3.1.1 (IAP for digital content, features, in-app currency, digital gift cards and vouchers, digital gifts to
creators), 3.1.2 (subscriptions), 3.1.3(b) (multiplatform: content bought elsewhere may be used if also sold in the app),
3.1.3(a)/(c)/(d)/(g) (reader apps, enterprise, person-to-person services, free stand-alone apps — **none applies to
Frenz**), 3.1.3(e) and 3.1.5(a) (goods and services used outside the app must NOT use IAP), 2.5.18 (ads).

| Product | Consumed | iPhone payment | Exception | Status |
|---|---|---|---|---|
| Frenz Coin pack | in Frenz | **Apple IAP consumable** only | — | built (server); app planned |
| AI credits / generation | in Frenz | FC (Apple-funded) | — | built (engine); see Q1 for web-funded FC |
| AI Pro / AI Max | in Frenz | **Apple auto-renewable subscription**, or one period in FC | — | built (server) |
| FrenzSave Pro / Business | in Frenz | FC; Apple subscription **planned** (needs App Store products) | — | review: add subscription products |
| Blue tick | in Frenz | FC | — | built (engine) |
| Ad Campaign (placements inside Frenz) | in Frenz | FC (Apple-funded) — never card on iPhone | the ad-management exception does **not** apply (Frenz is multi-purpose) | built (engine + route) |
| Gifts to creators | in Frenz | FC (Apple-funded) | — | built (engine + route) |
| Exclusive Sub | in Frenz | **not sold in the app**, no link out | — | built |
| Exclusive withdrawals | — | not in the iPhone app | — | unchanged |
| FC withdrawals | — | web-funded only (database) | — | built |
| Marketplace: see §6 | | | | |

Regional exceptions (US storefront link-outs, EU/Korea/Japan alternative payments) are **not** used anywhere.

## 6. Marketplace payment eligibility matrix

From the real product types (`store_products.category` 0351; `store_orders.service` 0358):

| Product class | What is bought | Used | iPhone | Web / Android | Confidence |
|---|---|---|---|---|---|
| Airtime top-up | mobile credit on a phone line (DT One) | outside the app (telecom service) | web-funded FC; never Apple-funded FC, never IAP (3.1.5(a)) | FC | high |
| Data bundle | mobile data on a phone line | outside (telecom) | same as airtime | FC | high |
| Bill payment | electricity, TV, etc. | outside (real-world service) | same | FC | high |
| Gift card for a **digital** service (Netflix, YouTube Music, Spotify, gaming: `subscription`, `gaming`) | a voucher redeemable for digital content | outside Frenz, but 3.1.1 says digital vouchers sold in an app need IAP | **not sold** until decided (§7 Q4) | FC | review |
| Gift card for **physical** retail (`gift_card`, `other`) | a voucher for goods or a shop | outside | web-funded FC | FC | review per product (the `category` column doesn't separate digital from physical) |

**Planned:** a per-product `ios_class` on `store_products` (`telecom` / `physical_voucher` / `digital_voucher` / `review`)
set by an admin, defaulting to `review` (not sold on iPhone), and `/api/store/*` refusing on iPhone accordingly. The
airtime/data/bill top-up is one class and needs no per-product field.

## 7. Decisions needed from the owner

1. **Web-funded coins inside the iPhone app.** 3.1.3(b) lets an app honour content bought elsewhere *if it is also sold
   in the app*. Coins are sold in the app (packs), so web-funded coins may arguably pay for in-app items on iPhone. The
   brief says not to assume it. Options: (a) iPhone in-app purchases draw **Apple-funded coins only**, the stricter
   rule; (b) any coins, relying on 3.1.3(b).
2. **Exclusive paid in Frenz Coin** is closed on this branch (the brief's rule "never convert Frenz Coin into Exclusive
   Sub balance"). It removes an existing path for members outside Africa (crypto → FC → Exclusive). Confirm.
3. **Promotional coins:** expiry (none, or N months) and what they may pay for.
4. **Digital gift cards in the iPhone app:** hide them (no IAP possible for variable supplier prices), or let
   Apple-funded coins pay for them (coins are IAP-bought, so the voucher is sold through IAP).

## 8. Plan (remaining)

1. Answer §7, then: iPhone spend-source rule (Q1) and promo class (Q3) in a migration with a PGlite proof.
2. Marketplace `ios_class` + route refusal (§6).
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
