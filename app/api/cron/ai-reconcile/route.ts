import { NextResponse } from "next/server";

import { flushFundingAlerts } from "@/lib/admin/funding-alerts";
import { reconcilePendingAdPayments } from "@/lib/ads-platform/payment-server";
import { expireFlutterwaveSitePlans, reconcileFlutterwaveRenewals } from "@/lib/ai/credits/flutterwave-plans";
import { reconcilePendingPlanAttempts } from "@/lib/ai/credits/plan-attempts";
import { reconcilePendingTopups } from "@/lib/ai/wallet/reconcile-topups";
import { reconcileCoinDeposits } from "@/lib/coin/deposits";
import { reconcileOwedCoinPurchases } from "@/lib/coin/pay-with-coins";
import { expireCryptoDeposits } from "@/lib/crypto/deposits";
import { sweepCoinNotifications } from "@/lib/coin/notify";
import { sweepGiftNotifications } from "@/lib/gift/gift-notify";
import { getLandingSettings } from "@/lib/landing/settings";
import { sweepAiJobs } from "@/lib/ai/recovery";
import { awardClosedWeek } from "@/lib/ai/weekly-top";
import { verifyProcessingPayouts } from "@/lib/rewards/paystack-payouts";
import { sweepAffiliateCommissions, sweepFollowerMilestones } from "@/lib/rewards/v2-sweeps";
import { sweepExclusiveAffiliates } from "@/lib/exclusive-affiliate/server";
import { sweepAutoWithdrawals } from "@/lib/sub/payout-account";
import { sweepFanout } from "@/lib/sub/fanout";
import { sweepSubReminders } from "@/lib/sub/reminders";
import { sweepCoinSubRenewals } from "@/lib/sub/wallet-pay";
import { expireWalletPlans, sweepCoinPlanRenewals } from "@/lib/plans/wallet-plans";
import { reconcilePendingSubPurchases } from "@/lib/sub/server";
import { expireTrials } from "@/lib/trial/engine";
import { convertDueTrials, sendTrialReminders } from "@/lib/trial/conversion";
import { sweepPrivacyExpiry } from "@/lib/privacy/center";
import { sweepSupplierCatalogs } from "@/lib/store/admin";
import { sweepStoreOrders, sweepSupplierBalances } from "@/lib/store/fulfil";
import { createAdminClient } from "@/lib/supabase/admin";
import { cronAuthorized } from "@/lib/cron/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** One page of live rows and one step each — never a backlog catch-up in one call. */
export const maxDuration = 120;

/**
 * The AI reconciliation sweep (Character Replace Part 5, §13 · §33).
 *
 * Finds the jobs nobody is polling — the member left the app, which is the
 * whole point of this Part — and moves each one step: a due finalization
 * retry is re-dispatched to the worker, a missed webhook is read from the
 * provider, a stalled row is ended and refunded, a pending announcement is
 * sent. Every step is the same idempotent function the live paths use
 * (lib/ai/recovery.ts), so running it beside a webhook changes nothing twice.
 *
 * Authorised exactly like every other cron here (lib/cron/auth.ts). NOT in
 * vercel.json — the Hobby plan's two cron slots are spent; GitHub Actions
 * (`.github/workflows/cron-ai-reconcile.yml`) is the clock, every ten
 * minutes, the same pattern as cron-ai-retention.
 */
async function run(request: Request) {
  if (!(await cronAuthorized(request))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  // 2026-10-09: ad payments whose provider webhook never arrived are confirmed every 10 minutes too
  // 2026-10-12: SUB purchases too — a paid subscription whose webhook never came and whose payer never got past the return page
  /*
    Part 3 (2026-10-23): wallet top-ups (Paystack + Flutterwave, each asked of ITS OWN provider) and AI plan purchases
    whose webhook never came and whose member never came back. Bounded batches with time budgets; every attempt is
    claimed (compare-and-set) before its provider is asked, and settling is idempotent on the reference, so an overlap
    with a webhook, a return page or another run credits once. Aggregate counts only in the response.
  */
  const [ai, adPayments, subPurchases, walletTopups, aiPlanPurchases, coinDeposits, exclusiveAffiliates, cryptoDepositsExpired] = await Promise.all([
    sweepAiJobs(),
    reconcilePendingAdPayments(createAdminClient()).catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    reconcilePendingSubPurchases().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    reconcilePendingTopups({ limit: 20, budgetMs: 45_000 }).catch(() => ({ error: "wallet top-up sweep failed" })),
    getLandingSettings()
      .then((s) => reconcilePendingPlanAttempts(s.frenzAiPlans, { limit: 10, budgetMs: 30_000 }))
      .catch(() => ({ error: "AI plan sweep failed" })),
    // Frenz Coin Part 4 (0280): coin deposits whose webhook never came, then every deposit whose hold is over
    reconcileCoinDeposits({ limit: 10, budgetMs: 20_000 }).catch(() => ({ error: "coin deposit sweep failed" })),
    // 0318: Exclusive affiliate commissions — deferred steps, 14-day holds that ended, available money paid into SUB
    // balances (before the auto-withdrawal sweep below, so it can include them)
    sweepExclusiveAffiliates().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // 0319: crypto deposits never paid within their time are closed (one with a transaction always waits for the admin)
    expireCryptoDeposits().catch(() => 0),
  ]);
  // 0218: any payment alert a webhook did not send yet; and the weekly AI prizes once a week has closed
  const [fundingAlerts, weeklyAwards, payouts, autoWithdrawals, privacyExpiry, subReminders, subFanout, followerMilestones, affiliateCommissions, sitePlanExpiry, flutterwaveRenewals, coinNotifications, giftNotifications, coinSubRenewals, coinPlanRenewals] = await Promise.all([
    flushFundingAlerts().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    awardClosedWeek(createAdminClient()).catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // Paystack payouts still processing whose webhook never came
    verifyProcessingPayouts().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // SUB auto-withdrawal: money a hold released, or left after an earlier payout finished
    sweepAutoWithdrawals().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // Part 17: temporary blocks and mutes that ended, and Boundary Modes whose time is up
    sweepPrivacyExpiry().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // Frenz Exclusive Part 5: renewal and expiry reminders for paid subscriptions (once each per period, 0250)
    sweepSubReminders().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // Part 6: announcement and private-post alerts still queued (0251): a few jobs, a few pages each
    sweepFanout().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // Rewards v2 (0255): follower milestones the follow trigger could not pay yet, and queued affiliate shares
    sweepFollowerMilestones().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    sweepAffiliateCommissions().catch((e: unknown) => ({ error: String(e).slice(0, 160) })),
    // 2026-10-23: Pro / Business plans on Flutterwave whose paid period (plus grace) ran out with no renewal
    expireFlutterwaveSitePlans().catch(() => ({ error: "site plan expiry failed" })),
    // Part 3.3: Flutterwave renewals a webhook may have missed — listed, re-verified by id, through the one renewal ledger
    reconcileFlutterwaveRenewals({ limit: 10, budgetMs: 20_000 }).catch(() => ({ error: "flutterwave renewal sweep failed" })),
    // Frenz Coin closeout: deposit held / released and withdrawal updates, each pushed once (claims) — after the deposit sweep above
    sweepCoinNotifications(50).catch(() => ({ error: "coin notification sweep failed" })),
    // Frenz Gift Coin Part 4.1 (0294): gift push / email the after-response dispatch never reached, failed sends (3 tries), stale claims
    sweepGiftNotifications(50).catch(() => ({ error: "gift notification sweep failed" })),
    // 0320: Exclusive subscriptions set to renew from the Frenz Coin wallet (the last day of access, up to 2 days after)
    sweepCoinSubRenewals({ limit: 30, budgetMs: 20_000 }).catch(() => ({ error: "coin subscription renewal sweep failed" })),
    // 0321: AI plans and Pro / Business set to renew from the wallet — renewed first, THEN the ended ones closed (below)
    sweepCoinPlanRenewals({ limit: 30, budgetMs: 20_000 }).catch(() => ({ error: "coin plan renewal sweep failed" })),
  ]);
  // 0347: coins taken for AI credits, the blue tick or an ad whose grant never landed — delivered once (idempotent)
  const coinPurchases = await reconcileOwedCoinPurchases(20).catch(() => ({ error: "coin purchase sweep failed" }));
  // 0351: digital code orders whose next supplier check is due (asked by their own reference, never re-bought), and
  // each switched-on supplier balance at most once an hour (a low-balance alert when it crosses the admin level)
  const storeOrders = await sweepStoreOrders({ limit: 20, budgetMs: 25_000 }).catch(() => ({ error: "store order sweep failed" }));
  const supplierBalances = await sweepSupplierBalances().catch(() => ({ error: "supplier balance sweep failed" }));
  // 0352: each keyed supplier’s catalogue is re-read every 6 h and goes on sale by itself (no keys = no call)
  const supplierCatalogs = await sweepSupplierCatalogs().catch(() => ({ error: "supplier catalogue sweep failed" }));
  // 0321: wallet plans past their end are closed and a site plan's role given back (each re-checked under its lock)
  const walletPlansExpired = await expireWalletPlans().catch(() => 0);
  /*
    Phase 4C.1: Pro free trials whose time is up (cancelled at their end, active after the 6 h conversion grace) are
    marked expired, and their paystack_trial plan row + "pro" role label given back — the approved 0332 function, one
    bounded call (200 rows, FOR UPDATE SKIP LOCKED, so an overlapping run skips rows another holds). It touches ONLY
    provider paystack_trial rows. It is cleanup, not the gate: Pro access already ends on the date (lib/monetization/plan.ts).
  */
  // Owner 2026-12-01: trials that reached their end are CHARGED for Pro first (lib/trial/conversion.ts), before the expiry below
  const proTrialConversions = await convertDueTrials({ limit: 10, budgetMs: 30_000 }).catch(() => ({ error: "pro trial conversion failed" }));
  // ...and every member whose trial is charged within 24 hours is told the amount and date, once (D8)
  const proTrialReminders = await sendTrialReminders({ limit: 50 }).catch(() => ({ error: "pro trial reminders failed" }));
  const proTrialsExpired = await expireTrials(200).then((n) => (n === null ? { error: "pro trial expiry failed" } : n)).catch(() => ({ error: "pro trial expiry failed" }));
  return NextResponse.json({ ...ai, adPayments, subPurchases, walletTopups, aiPlanPurchases, coinDeposits, exclusiveAffiliates, cryptoDepositsExpired, fundingAlerts, weeklyAwards, payouts, autoWithdrawals, privacyExpiry, subReminders, subFanout, followerMilestones, affiliateCommissions, sitePlanExpiry, flutterwaveRenewals, coinNotifications, giftNotifications, coinSubRenewals, coinPlanRenewals, coinPurchases, storeOrders, supplierBalances, supplierCatalogs, walletPlansExpired, proTrialConversions, proTrialReminders, proTrialsExpired });
}

export const GET = run;
export const POST = run;
