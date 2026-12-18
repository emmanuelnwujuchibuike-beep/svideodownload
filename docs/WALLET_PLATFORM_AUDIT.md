# Frenz Wallet — audit and plan (2026-12-18)

Phase 1 of the "Unified wallet & Bachs" brief: what already exists, what is missing, and the plan. Nothing in production
was changed to write this.

## The short version

The unified wallet **already exists on the website**. It is the Frenz Coin wallet (1 FC = 1 US cent, integer cents,
product `frenz_coin` in `ai_product_balances` / `ai_product_ledger`, migrations 0279 onward). It is funded through the
Bachs hosted checkout and is already spendable on most Frenz services. What is missing is mainly in the **iOS app**,
plus Bachs virtual accounts.

## What exists (website), mapped to the brief

| Brief | Status | Where |
| --- | --- | --- |
| USD wallet: available / pending / held, history | live | `lib/coin/wallet.ts`, `/api/coin/wallet`, `/api/coin/history`, `features/wallet/` |
| Bachs funding: checkout, verify, signed webhook, idempotent settle, hold | live | `lib/bachs/*`, `lib/coin/deposits.ts`, `/api/coin/deposits{,/verify}`, `/api/bachs/webhook` |
| Configurable min/max top-up and hold | live | `lib/coin/config.ts` `deposits`, Admin → Frenz Coin |
| Ledger with idempotency keys, row locks, no negative balance | live | 0279 `transfer_coins`, 0347 `pay_with_coins`, constraints on `ai_product_balances` |
| Downloader Pro / Business, AI Pro / Max from the wallet, renew from wallet | live | 0321, `/api/plans/wallet-pay`, `/api/plans/auto-renew`, 10-minute sweep |
| AI credits from the wallet | live | 0347, `/api/ai/balance/wallet-pay` |
| Ad campaigns from the wallet | live | `lib/ads-platform/payment-server.ts` (purpose `ad_campaign`) |
| Digital codes / gift cards from the wallet | live | 0351 store, `/api/store/*`, supplier finance in Admin |
| Creator Exclusive subscriptions, auto-renew, short-wallet notice | live | 0320, `/api/sub/wallet-pay`, `/api/sub/auto-renew` |
| Paid blue tick | live | `/api/verification/paid/wallet` |
| Grants that failed are retried, never issued twice | live | `coin_purchases` + `reconcileOwedCoinPurchases` |
| Admin: fund, deduct, reversals, chargebacks, transfers, withdrawals, crypto | live | `/api/admin/wallet/*` |
| Freeze / restrict a wallet | live | 0281 restriction scope, `coin_wallet_block_reason` |

## Gaps

1. **iOS app spending.** The app can now add coins (Wallet → Add Frenz Coins), but it cannot yet pay for anything from
   the wallet except gifts. This is the main work, and it depends on the Apple decision below.
2. **Bachs virtual accounts** — **built 2026-12-18** (0357, HANDOFF 0m). Bachs gives one number per business account, so
   members put their wallet number in the narration. Per-member numbers would need a Connect account and BVN per member.
3. **Ledger shape.** The ledger is one signed row per wallet movement, with fee rows, not strict double-entry against
   house accounts. It balances (balance = Σ delta) and is reconciled, but a double-entry view for finance reports is a
   **planned** improvement. Not a rewrite: a house-account mirror written by the same SQL functions.
4. **Closed loop.** The brief asks for no transfers and no withdrawals. The wallet has both today (an earlier owner
   decision; Parts 5–6). Turning them off is an Admin switch. This is an owner decision, not a code change.
5. **One "wallet hub" page in the app** listing everything payable from the wallet (plans, AI, ads, store, Exclusive).

## The Apple question (decides gap 1)

Guideline 3.1.1: digital content or features **used inside the app** (AI credits, Pro, Exclusive, coins for gifts)
must be sold with Apple in-app purchase in the iOS app. A top-up into a wallet that is then spent on those is the same
thing, and review treats it so. 3.1.1 also says digital gifts to creators must use IAP.

What *may* be paid outside IAP:

- **Goods and services used outside the app** (3.1.3(e), 3.1.5). This is how bill-payment apps (airtime, data,
  electricity, TV) take Bachs or Paystack on iOS: the thing bought is not consumed in the app.
  In Frenz: **digital codes and gift cards for other services** (the store) and arguably **ad campaigns** (an
  advertiser buying reach, like the Meta Ads Manager app).
- **Content bought on the website** (3.1.3(b), multiplatform): it can be *used* in the app. Apple only requires that it
  also be offered through IAP in the app, and the app must not point users to the website to buy.
- **United States storefront:** since May 2025 apps may link to their own web checkout. That does not apply to the
  Nigerian storefront.

## Plan (each phase behind a feature flag, merged when tested)

1. **App: wallet hub + store** — spend the wallet on digital codes and gift cards in the app (allowed: used outside the app).
2. **App: ad campaigns from the wallet** — the advertiser flow paying with `ad_campaign`.
3. **App: AI, Pro and Exclusive** — the owner chooses: (a) hide these purchases in the iOS app (members who bought on
   the website keep them), (b) add StoreKit IAP for them, or (c) wallet pay and accept the review risk.
4. **Bachs virtual accounts** — done (one Frenz number, matched by wallet number). Needs the capability and key scopes switched on.
5. **Double-entry house-account mirror + reconciliation report** in Admin.
6. **Closed-loop switch** — if the owner wants transfers and withdrawals off.
