import { subscriptionCharge, usd, withdrawalSplit } from "@/lib/creator/membership/engine";
import { EXCLUSIVE_AFFILIATE_DEFAULTS, type ExclusiveAffiliateConfig } from "@/lib/exclusive-affiliate/config";
import { SUB_DEFAULTS, withdrawalFlatFeeCents, type SubConfig } from "@/lib/rewards/config";

import type { Guide } from "./guides";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  PUBLIC EARNING GUIDES — /earn/<slug> (owner, 2026-11-06: "the exclusive features are not indexed")
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Each guide answers one family of searches: how to monetise content, earning from exclusive posts, withdrawing to a
 * Nigerian bank, ways to earn from activities and posts, starting for free, fees and withdrawal options, pricing, the
 * affiliate programme and protecting paid content.
 *
 * 🔴 THE TRUTH RULE. Fees, limits and holds are admin settings, so the copy is a FUNCTION of them: the route renders it
 * from the live settings, and a saved change regenerates the pages (`revalidatePath("/", "layout")`). Never type an
 * amount into this file. A switched-off feature drops out of the copy (see the tests).
 *
 * 🔴 "INSTANTLY" IS ANSWERED, NOT PROMISED. People search for it, and the honest answer has a real delay in it: a paid
 * subscription waits out the hold first. No earnings figures, counts or testimonials. The worked examples are the fee
 * arithmetic on a chosen price, and say so.
 */

export interface EarnFacts {
  sub: SubConfig;
  affiliate: ExclusiveAffiliateConfig;
  /** paying for and renewing a subscription from the Frenz Coin wallet */
  walletOn: boolean;
  /** the creator's share of a gift, in percent; null when gifting is not configured */
  giftSharePercent: number | null;
  giftHoldHours: number;
  /** received gifts can be converted to Frenz Coin */
  giftConvertible: boolean;
  /** the live credit activities (lib/profile-landing/earn.ts), each only while it is switched on */
  activities: { title: string; body: string }[];
  followerMilestones: { followers: number; credits: number }[];
  /** how credits become money, from the live rules */
  cashOut: string;
}

/** Used for paths and dates only (the sitemap, related-link labels). The route always renders from the live settings. */
export const DEFAULT_EARN_FACTS: EarnFacts = {
  sub: SUB_DEFAULTS,
  affiliate: EXCLUSIVE_AFFILIATE_DEFAULTS,
  walletOn: false,
  giftSharePercent: null,
  giftHoldHours: 0,
  giftConvertible: false,
  activities: [],
  followerMilestones: [],
  cashOut: "",
};

const UPDATED = "2026-11-06";
const START = "/earn/start";
const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
const hours = (n: number) => `${n} ${n === 1 ? "hour" : "hours"}`;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** "after 24 working hours (counted Monday to Friday, Lagos time)". Both holds can apply, and the later one wins. */
function holdPhrase(sub: SubConfig): string {
  const parts = [sub.holdWorkingHours > 0 ? `${sub.holdWorkingHours} working hours (counted Monday to Friday, Lagos time)` : null, sub.holdDays > 0 ? days(sub.holdDays) : null].filter(Boolean);
  return parts.length ? `after ${parts.join(" or ")}` : "as soon as the payment is verified";
}

function flatPhrase(sub: SubConfig): string {
  const f = sub.flatFees;
  return `${usd(f.underCents)} below ${usd(f.midFromCents)}, ${usd(f.midCents)} from ${usd(f.midFromCents)} to ${usd(f.overAboveCents)}, and ${usd(f.overCents)} above ${usd(f.overAboveCents)}`;
}

function affiliateRate(a: ExclusiveAffiliateConfig): string {
  if (a.basis === "fixed") return `${usd(a.fixedCents)} per subscription`;
  return `${pct(a.rateBp / 100)} of ${a.basis === "price" ? "the subscription price" : "the buyer's service fee"}`;
}

export function earnGuides(f: EarnFacts): Guide[] {
  const { sub, affiliate: aff } = f;
  const buy = pct(sub.purchaseFeePercent);
  const out = pct(sub.withdrawalFeePercent);
  const keep = pct(100 - sub.withdrawalFeePercent);
  const hold = holdPhrase(sub);
  const ten = 1000;
  const tenCharge = subscriptionCharge(ten, sub.purchaseFeePercent);
  const tenOut = withdrawalSplit(ten, sub.withdrawalFeePercent);
  const hundred = 10_000;
  const hundredOut = withdrawalSplit(hundred, sub.withdrawalFeePercent);
  const hundredFlat = withdrawalFlatFeeCents(hundred, sub.flatFees);
  const minFlat = withdrawalFlatFeeCents(sub.minWithdrawalCents, sub.flatFees);
  const walletPay = f.walletOn ? ", or from their Frenz Coin wallet" : "";

  return [
    /* ───────────────────────── monetise your content, for free ───────────────────────── */
    {
      path: "/earn/how-to-monetize-your-content",
      section: "earn",
      title: "How to Monetise Your Content for Free | Frenzsave",
      description: `How to monetize your content on Frenzsave: free to set up, you choose the monthly price, and followers pay to open your exclusive photos and videos.`,
      h1: "How to monetise your content for free",
      intro: `Monetising your content means people pay you directly to see your best work, instead of you waiting for ads or brand deals. On Frenzsave you can do this without paying anything up front: setting up Frenz Exclusive is free, and fees only apply once money is moving.`,
      intent: "how to monetise my content, monetise your contents for free, monetize content",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "What monetising your content looks like here",
          paragraphs: [
            `You keep posting free content to grow your audience, and you put your most valuable photos and videos behind a subscription. A follower pays your price and gets ${days(sub.periodDays)} of access to everything on your Exclusive tab. Followers who haven't paid see a locked preview, which is what makes them curious enough to subscribe.`,
            "This works for almost any kind of creator: tutorials, recipes, fitness plans, behind-the-scenes footage, photography, comedy sketches or early access to your videos. What matters is that subscribers get something they can't find on your free posts.",
          ],
        },
        {
          h2: "Set it up in five steps",
          steps: [
            "Create a free Frenzsave account, or sign in to the one you have.",
            "Open the Exclusive tab on your profile.",
            `Set a monthly price between ${usd(sub.minPriceCents)} and ${usd(sub.maxPriceCents)}.`,
            "Save the bank account or payout details you want to be paid to.",
            "Publish your first exclusive post, then share your profile link with your followers.",
          ],
        },
        {
          h2: "What free really means",
          paragraphs: [
            `There is no sign-up cost, monthly charge or follower minimum for creators. Frenzsave earns from two fees instead: your subscriber pays a ${buy} service fee on top of your price, and a withdrawal fee comes out when you cash out. So if nobody subscribes, you owe nothing.`,
          ],
          bullets: [
            "Your first subscribers usually come from people who already follow you, so start by telling them what they'll get.",
            "A few strong posts ready on day one give a new subscriber a reason to stay.",
            "A regular posting schedule gives people a reason to pay again when their access ends.",
          ],
        },
      ],
      faqs: [
        { q: "Can I monetise my content with few followers?", a: "Yes. There is no follower minimum to turn on Exclusive. What you earn depends on how many people choose to pay, so a small audience that cares about your work can still subscribe." },
        { q: "How much money can I make?", a: "Nobody can honestly promise a figure. It depends on your price, your audience and how often you post. The fee guide shows exactly what you keep from each payment." },
        { q: "Do I have to stop posting free content?", a: "No. Your public posts and reels carry on as normal. Exclusive is a separate tab, and most creators need their free posts to bring new people in." },
      ],
      related: ["/earn", "/earn/start-earning-for-free", "/earn/earn-from-exclusive-posts", "/earn/exclusive-post-fees-and-withdrawals"],
      cta: { href: START, label: "Start monetising for free" },
    },

    /* ───────────────────────── earn from exclusive posts ───────────────────────── */
    {
      path: "/earn/earn-from-exclusive-posts",
      section: "earn",
      title: "Earn From Exclusive Posts: How It Works | Frenzsave",
      description: `Earn from making exclusive posts on Frenzsave. Subscribers pay your price for ${days(sub.periodDays)} of access, and the full price you set goes to your balance.`,
      h1: "Earn from making exclusive posts",
      intro: `An exclusive post is a photo, video or set of items that only your paying subscribers can open. Everyone else sees it locked, with a blurred preview if you choose one. Each subscription adds your full price to your Exclusive balance, ready to withdraw once the payment clears.`,
      intent: "earn from making exclusive posts, earn from exclusive posts, paid subscribers, sell exclusive content",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "From a post to money in your balance",
          steps: [
            "You publish a post on your Exclusive tab and choose how blurry the locked preview looks.",
            "A follower or someone browsing the Exclusive feed sees it locked and taps Subscribe.",
            `They pay your price plus the ${buy} service fee by card or bank through our payment partners${walletPay}.`,
            `Once the payment is verified they can open your exclusive posts for ${days(sub.periodDays)}, and you are notified.`,
            `Your full price lands in your Exclusive balance and can be withdrawn ${hold}.`,
          ],
        },
        {
          h2: "Ways to make more from each subscriber",
          bullets: [
            "Offer 3, 6 or 12 month bundles at your own price, so people can commit for longer.",
            "Run a limited promotion when you launch or have something new to show.",
            "Send announcements to your subscribers so they know when new work is up.",
            "Followers can also send you gifts on your posts, so a fan can tip you on top of a subscription.",
          ],
        },
        {
          h2: "What sells, and what isn't allowed",
          paragraphs: [
            "Subscribers pay for work they can't get anywhere else: full tutorials instead of clips, behind-the-scenes footage, early access and personal updates. Tell people specifically what they'll get, because a vague promise is hard to pay for.",
            "Everything you post must follow the Frenzsave terms. Only post work you own or have permission to sell. Sexually explicit content is not allowed, and a post you mark Mature can only be opened by subscribers who have confirmed they are adults.",
          ],
        },
      ],
      faqs: [
        { q: "Does a subscriber pay for each exclusive post?", a: `No. One payment opens all of your exclusive posts for ${days(sub.periodDays)}, or longer if they choose one of your bundles.` },
        { q: "Do subscriptions renew automatically?", a: f.walletOn ? "A card or bank payment doesn't renew by itself, so subscribers pay again when access ends. A subscriber who pays from their Frenz Coin wallet can switch on automatic renewal from the wallet." : "No. Each period is a new payment, and subscribers are reminded before their access ends." },
        { q: "What happens to my earnings if a subscriber asks for a refund?", a: "A refund or a payment dispute can reverse the earnings from that payment, so it's taken back from your balance." },
      ],
      related: ["/earn", "/earn/how-to-monetize-your-content", "/earn/exclusive-subscription-pricing", "/earn/protect-your-exclusive-content"],
      cta: { href: START, label: "Make your first exclusive post" },
    },

    /* ───────────────────────── Nigerian banks ───────────────────────── */
    {
      path: "/earn/withdraw-to-nigerian-banks",
      section: "earn",
      title: "Earn and Withdraw to Nigerian Banks | Frenzsave",
      description: `Withdraw your exclusive post earnings to a Nigerian bank account in naira. See the minimum of ${usd(sub.minWithdrawalCents)}, the fees, the waiting time and how to set up automatic payouts.`,
      h1: "Earn and withdraw to Nigerian banks from your exclusive posts",
      intro: `If you are a creator in Nigeria, your exclusive post earnings go straight to your own bank account in naira. Save your account once, and you can withdraw when you choose or have new earnings sent automatically.`,
      intent: "earn and withdraw to Nigeria banks from your exclusive post, withdraw to Nigerian bank, earn in naira",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "How to withdraw to your bank",
          steps: [
            "Open your Exclusive earnings and choose Withdraw.",
            "Pick your bank and enter your account number. The account name is looked up for you, so you can check it's yours before you continue.",
            `Enter an amount of at least ${usd(sub.minWithdrawalCents)}. You'll see the fee and what you receive before you confirm.`,
            "Confirm. You are notified when the money has been sent.",
          ],
        },
        {
          h2: "How long it takes",
          paragraphs: [
            `There are two separate waits. First, a new subscription payment becomes available to withdraw ${hold}. Second, once you request a withdrawal to a Nigerian bank, it is ${sub.autoPayout ? "usually sent straight away through Paystack or Flutterwave" : "sent through Paystack or Flutterwave after a quick review"}.`,
            `To protect your money, a withdrawal waits for a quick safety check when the bank account was saved less than ${hours(sub.newAccountHoldHours)} ago, when it is above ${usd(sub.autoPayoutMaxCents)}, or when your instant payouts in the last 24 hours would pass ${usd(sub.autoPayoutDailyMaxCents)}.`,
          ],
        },
        {
          h2: "Naira and dollars",
          paragraphs: [
            `Your price and balance are shown in US dollars, which keeps your earnings steady. A Nigerian subscriber pays in naira at the live rate, and your withdrawal is paid in naira at the live market rate, with no markup added. The ${out} withdrawal fee and the flat fee still apply.`,
          ],
          bullets: [
            "Turn on automatic withdrawal to have new earnings sent to your saved account as they become available.",
            "If a withdrawal is declined or your bank returns it, the whole amount, fees included, goes back to your balance.",
            "You can only have one withdrawal in progress at a time.",
          ],
        },
      ],
      faqs: [
        { q: "Which Nigerian banks can I withdraw to?", a: "You choose from the list of banks our payment partners support when you withdraw. Your account number is checked against the bank before anything is sent." },
        { q: "What is the minimum withdrawal?", a: `${usd(sub.minWithdrawalCents)}, and your balance must also cover the ${usd(minFlat)} flat fee on top.` },
        { q: "Do I need a business account?", a: "No. A personal account is fine." },
      ],
      related: ["/earn", "/earn/exclusive-post-fees-and-withdrawals", "/earn/earn-from-exclusive-posts", "/earn/ways-to-earn"],
      cta: { href: START, label: "Set up your payouts" },
    },

    /* ───────────────────────── ways to earn ───────────────────────── */
    {
      path: "/earn/ways-to-earn",
      section: "earn",
      title: "Ways to Earn From Your Activities and Posts | Frenzsave",
      description: `Every way to earn on Frenzsave from your posts and activities: exclusive subscriptions${f.giftSharePercent !== null ? ", gifts" : ""}${aff.enabled ? ", referrals" : ""} and credits, and how quickly each one pays.`,
      h1: "Ways you can earn from your activities and posts",
      intro: "There's more than one way to earn on Frenzsave, and they don't all work the same way. Some pay real money you can withdraw, and others pay credits you use on Frenz AI tools. This guide lists each one and how soon you can use what you earned.",
      intent: "ways you can earn instantly from activities and posts you make, earn from posts, earn from activities",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "Earn money from your posts",
          bullets: [
            `Exclusive subscriptions: followers pay your price to open your exclusive posts. You receive the full price, and a ${out} fee comes out when you withdraw.`,
            ...(f.giftSharePercent !== null ? [`Gifts: followers can send gifts on your public posts, your exclusive posts and in chat. You receive ${pct(f.giftSharePercent)} of a gift's value${f.giftConvertible ? ", which you can convert to Frenz Coin" : ""}.`] : []),
            ...(aff.enabled ? [`Exclusive affiliate programme: promote other creators' Exclusive pages and earn ${affiliateRate(aff)} when someone subscribes through your link.`] : []),
          ],
        },
        ...(f.activities.length || f.followerMilestones.length
          ? [
              {
                h2: "Earn credits from your activities",
                bullets: [...f.activities.map((a) => `${a.title}: ${a.body}`), ...f.followerMilestones.map((m) => `Reach ${m.followers.toLocaleString("en-US")} real followers: earn ${m.credits.toLocaleString("en-US")} credits, once.`)],
                ...(f.cashOut ? { paragraphs: [f.cashOut] } : {}),
              },
            ]
          : []),
        {
          h2: "Can you earn instantly?",
          paragraphs: [
            `Not everything is instant, and it's worth knowing which is which. Exclusive subscription money can be withdrawn ${hold}. After that, a withdrawal to a Nigerian bank is ${sub.autoPayout ? "usually sent straight away" : "sent after a quick review"}.`,
            ...(f.giftSharePercent !== null && f.giftHoldHours > 0 ? [`A gift you receive is held for ${hours(f.giftHoldHours)} before you can use it.`] : []),
            ...(aff.enabled ? [`Affiliate commissions stay pending for ${days(aff.holdDays)} after the payment, in case it is refunded.`] : []),
          ],
        },
      ],
      faqs: [
        { q: "Are credits the same as money?", a: "No. Credits are for Frenz AI tools, and only credits that meet the cash-out rules can be withdrawn. Exclusive earnings are real money in a separate balance and never mix with credits." },
        { q: "Can I do all of these at once?", a: "Yes. They don't exclude each other, so you can run an Exclusive page, receive gifts and earn credits on the same account." },
        { q: "Does it cost anything to take part?", a: "No. Joining and taking part are free. Fees only apply when money moves: on subscription payments, gifts and withdrawals." },
      ],
      related: ["/earn", "/earn/earn-from-exclusive-posts", ...(aff.enabled ? ["/earn/exclusive-affiliate-programme"] : []), "/earn/withdraw-to-nigerian-banks"],
      cta: { href: START, label: "Start earning" },
    },

    /* ───────────────────────── 5 things to know ───────────────────────── */
    {
      path: "/earn/start-earning-for-free",
      section: "earn",
      title: "5 Things to Know to Start Earning for Free | Frenzsave",
      description: "5 things every new creator should know before earning on Frenzsave for free: what it costs, what to post, how to price it, when you get paid and how to get subscribers.",
      h1: "5 things to know to start earning for free",
      intro: "Starting to earn from your content doesn't take money or a big following, but a few things are easier to get right from the first day. Here are the five that matter most before you publish your first exclusive post.",
      intent: "5 things to know to start earning for free, start earning for free, how to start earning online",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "1. Starting costs nothing, but earning has fees",
          paragraphs: [`There is no sign-up cost or monthly charge. Your subscriber pays a ${buy} service fee on top of your price, and when you withdraw you pay ${out} plus a small flat fee. On a ${usd(ten)} price, that leaves ${usd(tenOut.netCents)} of the price for you before the flat fee.`],
        },
        {
          h2: "2. Your free posts are your advertising",
          paragraphs: ["Almost nobody pays a stranger. People subscribe after your free posts have shown them what you do, so keep posting publicly and use those posts to point at your exclusive work."],
        },
        {
          h2: "3. Choose a price you can explain",
          paragraphs: [`You can charge anywhere from ${usd(sub.minPriceCents)} to ${usd(sub.maxPriceCents)} a month. Start with a price your audience can pay without thinking too hard, and raise it once your exclusive page has plenty on it.`],
        },
        {
          h2: "4. Money takes a little time to reach you",
          paragraphs: [`A new payment can be withdrawn ${hold}, and the minimum withdrawal is ${usd(sub.minWithdrawalCents)}. Save your payout details early so you aren't setting them up on the day you want your money.`],
        },
        {
          h2: "5. Subscribers leave if nothing new appears",
          paragraphs: [`A payment buys ${days(sub.periodDays)} of access, and people decide whether to pay again when it ends. Post regularly, tell subscribers what's coming, and treat each month as something they choose again.`],
        },
      ],
      faqs: [
        { q: "Do I need special equipment?", a: "No. A phone is enough. People pay for what you show them, and clear sound and good light matter more than an expensive camera." },
        { q: "How long until I earn my first money?", a: "That depends on your audience, and no one can honestly give you a date. Telling your existing followers on launch day is usually the quickest way to find out if they want it." },
        { q: "Can I try it and stop later?", a: "Yes. You can stop offering subscriptions, and people who have already paid keep the access they paid for until it ends." },
      ],
      related: ["/earn", "/earn/how-to-monetize-your-content", "/earn/exclusive-subscription-pricing", "/earn/ways-to-earn"],
      cta: { href: START, label: "Start earning for free" },
    },

    /* ───────────────────────── fees and withdrawal options ───────────────────────── */
    {
      path: "/earn/exclusive-post-fees-and-withdrawals",
      section: "earn",
      title: "Exclusive Post Fees and Ways to Withdraw | Frenzsave",
      description: `Every fee on Frenzsave exclusive posts, with worked examples: a ${buy} buyer fee, a ${out} withdrawal fee and a small flat fee, plus each way to withdraw your earnings.`,
      h1: "Earn from your exclusive posts: fees and ways to withdraw",
      intro: `Fees are easier to judge when you can see all of them at once, so here is every one Frenzsave charges on exclusive posts. There are three, nothing is charged until money moves, and you see the exact amount before you confirm a withdrawal.`,
      intent: "earn from your exclusive posts without too much fees and withdraw in different ways, low fees, withdrawal options",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "All three fees",
          bullets: [
            `Service fee, ${buy}: paid by your subscriber on top of your price, so it doesn't reduce what you earn.`,
            `Withdrawal fee, ${out}: taken from the amount you withdraw.`,
            `Flat withdrawal fee: ${flatPhrase(sub)}. It comes from your balance on top of the amount you withdraw.`,
          ],
        },
        {
          h2: "Worked examples",
          paragraphs: [
            `On a ${usd(ten)} subscription, your subscriber pays ${usd(tenCharge.totalCents)} and ${usd(ten)} goes into your balance.`,
            `If you withdraw ${usd(hundred)}, the ${out} fee is ${usd(hundredOut.feeCents)} and ${usd(hundredOut.netCents)} is paid to you. The ${usd(hundredFlat)} flat fee also comes from your balance, so you need ${usd(hundred + hundredFlat)} available. These examples show the fee arithmetic only and aren't a forecast of earnings.`,
          ],
        },
        {
          h2: "Different ways to withdraw",
          bullets: [
            `Nigerian bank account: paid in naira through Paystack or Flutterwave, ${sub.autoPayout ? "usually straight away" : "after a quick review"}.`,
            "Automatic withdrawal: new earnings go to your saved Nigerian account as they become available.",
            "Bank account outside Nigeria: enter your account and SWIFT code, and our team sends it after a quick review.",
            "PayPal: enter your PayPal email, and our team sends it after a quick review.",
          ],
        },
        {
          h2: "How to keep more of what you earn",
          paragraphs: [`The percentage fee is the same whatever you withdraw, but the flat fee is charged per withdrawal, so one larger withdrawal costs less in flat fees than many small ones. On every amount you take out, you keep ${keep} before the flat fee.`],
        },
      ],
      faqs: [
        { q: "How much do I keep from my subscription price?", a: `${keep} of the price you set, less the flat fee on each withdrawal. The flat fee is per withdrawal rather than per subscription.` },
        { q: "Are there any monthly or listing fees?", a: "No. There is no monthly charge, no charge for posting and no charge to set up." },
        { q: "Is tax taken out?", a: "No. Frenzsave doesn't deduct tax from your earnings, so any tax due where you live is yours to handle." },
      ],
      related: ["/earn", "/earn/withdraw-to-nigerian-banks", "/earn/exclusive-subscription-pricing", "/earn/earn-from-exclusive-posts"],
      cta: { href: START, label: "Start with no setup fee" },
    },

    /* ───────────────────────── pricing ───────────────────────── */
    {
      path: "/earn/exclusive-subscription-pricing",
      section: "earn",
      title: "How Much to Charge for Exclusive Content | Frenzsave",
      description: `How to price your exclusive content: pick a monthly price from ${usd(sub.minPriceCents)} to ${usd(sub.maxPriceCents)}, offer bundles and run promotions without cutting your regular price.`,
      h1: "How much to charge for your exclusive content",
      intro: "The right price is one your audience will pay and you can keep giving value for. There's no perfect number, but there is a sensible way to choose one and test it, using the bundles and promotions already built into Exclusive.",
      intent: "how much to charge for exclusive content, subscription price, creator pricing",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "Choosing your first price",
          steps: [
            "Look at what you can keep delivering each month, since people are paying for ongoing work.",
            "Think about your audience's budget, especially if most of them pay in naira.",
            `Remember your subscriber sees your price plus the ${buy} service fee.`,
            "Pick a low price you'd be comfortable keeping for a few months, then review it when you have subscribers.",
          ],
        },
        {
          h2: "Bundles for longer commitments",
          paragraphs: ["Alongside your monthly price you can offer 3, 6 or 12 month bundles at a price you set. A bundle gives a subscriber a reason to commit for longer, and it means they don't have to remember to pay again every month."],
        },
        {
          h2: "Promotions without a permanent discount",
          paragraphs: ["A promotion lowers your price for a limited time or number of people, then your regular price comes back by itself. Launch week or a big new series is a natural moment to run one, because it gives people a reason to decide today."],
        },
      ],
      faqs: [
        { q: "Can I change my price later?", a: "Yes. A new price applies to new payments, and people who already paid keep the access they bought." },
        { q: "Should I price in naira?", a: "Prices are set in US dollars. A Nigerian subscriber pays the equivalent in naira at the live rate at checkout." },
        { q: "Should I start low or high?", a: "Most new creators find starting lower easier, because it's easier to raise a price once you've shown what you offer. Your audience is the real test, so watch who subscribes and adjust." },
      ],
      related: ["/earn", "/earn/exclusive-post-fees-and-withdrawals", "/earn/start-earning-for-free", "/earn/earn-from-exclusive-posts"],
      cta: { href: START, label: "Set your price" },
    },

    /* ───────────────────────── affiliate ───────────────────────── */
    {
      path: "/earn/exclusive-affiliate-programme",
      section: "earn",
      title: "Earn as an Exclusive Affiliate | Frenzsave",
      description: "Earn without posting exclusive content yourself. The Frenzsave Exclusive affiliate programme pays you when someone subscribes to a creator through your link.",
      h1: "Earn by promoting creators with the Exclusive affiliate programme",
      intro: aff.enabled
        ? `You don't need your own subscribers to earn from Exclusive. As an approved affiliate, you share links to creators who have opted in, and you earn ${affiliateRate(aff)} when someone subscribes through your link.`
        : "The Exclusive affiliate programme lets approved members earn by sharing links to creators who have opted in. New commissions are paused at the moment, and this page explains how the programme works.",
      intent: "affiliate programme, earn from referrals, earn without creating content",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "How it works",
          steps: [
            "Apply in the app from Exclusive, telling us where you'd share your links.",
            "Our team reviews your application and tells you the outcome.",
            "Once approved, you get links for the creators taking part.",
            "Someone clicks your link and subscribes, and the commission appears on your dashboard.",
          ],
        },
        {
          h2: "The terms",
          bullets: [
            ...(aff.enabled ? [`Commission: ${affiliateRate(aff)}${aff.subsequentPurchases ? ", on first payments and repeat payments" : ", on the first payment by each subscriber to that creator"}.`] : []),
            `Tracking: a click counts for ${days(aff.attributionDays)}.`,
            `Holding period: a commission stays pending for ${days(aff.holdDays)} after the payment, in case it's refunded.`,
            "Payment: commissions go into your Exclusive balance, and they withdraw the same way as subscription earnings.",
            "A refund or a payment dispute reverses the commission on that payment.",
          ],
        },
        {
          h2: "If you are a creator",
          paragraphs: ["Taking part is your choice. You can switch on a setting that lets affiliates promote your Exclusive, which gives you people who are motivated to send you subscribers. You stay in control of your own page and your own price."],
        },
      ],
      faqs: [
        { q: "Does it cost anything to apply?", a: "No. Applying is free, and you don't need to run your own Exclusive page." },
        { q: "Is this the same as the Frenz AI affiliate programme?", a: "No. They are separate programmes with their own rules, rates and members." },
        { q: "Can I use my own link to subscribe?", a: "Affiliate links are for sharing with other people. Referred purchases are watched for abuse, and unusual activity is held for review." },
      ],
      related: ["/earn", "/earn/ways-to-earn", "/earn/withdraw-to-nigerian-banks", "/earn/earn-from-exclusive-posts"],
      cta: { href: START, label: "Get started on Frenzsave" },
    },

    /* ───────────────────────── protect ───────────────────────── */
    {
      path: "/earn/protect-your-exclusive-content",
      section: "earn",
      title: "How to Protect Your Exclusive Content | Frenzsave",
      description: "How Frenzsave protects paid photos and videos: private storage, access checks and expiring links, watermarks, and an honest answer about screenshots.",
      h1: "How your exclusive content is protected",
      intro: "Selling your work only makes sense if non-subscribers can't simply take it. Here's what protects your exclusive posts on Frenzsave, and where every platform, including this one, has limits that are better to know about up front.",
      intent: "protect exclusive content, can subscribers screenshot, stop content leaks",
      capability: { kind: "earn" },
      updated: UPDATED,
      article: true,
      blocks: [
        {
          h2: "What stops people who haven't paid",
          bullets: [
            "Exclusive files are kept in private storage, apart from your public posts.",
            "Our server checks a viewer's access each time a post is opened.",
            "Media links expire within minutes, so a copied link soon stops working.",
            "Non-subscribers only see a locked preview, and you choose how blurry it is.",
            "Exclusive posts stay out of Google, and their files never appear on this site's public pages.",
          ],
        },
        {
          h2: "What discourages subscribers from copying",
          bullets: [
            "Saving and downloading are switched off in the viewer.",
            ...(sub.watermark ? ["A light watermark shows the viewer's @handle, so a leaked copy can point back to them."] : []),
            "Posts are covered while the app is in the background.",
            "On computers, a screenshot taken with a keyboard shortcut is reported to you.",
          ],
        },
        {
          h2: "The honest limit: screenshots",
          paragraphs: ["No website or app can fully stop someone photographing a screen, and phones don't tell web apps when a screenshot is taken. If you find your work posted elsewhere without permission, you can report it. Anyone who abuses access can be removed from your subscribers."],
        },
      ],
      faqs: [
        { q: "Can subscribers screenshot my posts?", a: "Screenshots can't be fully blocked on any platform. Frenzsave makes copying harder and traceable with a watermark, and it reports keyboard screenshots on computers, but phones don't report them to web apps." },
        { q: "Will my exclusive posts show up on Google?", a: "No. Exclusive posts aren't public pages. Only general guides like this one are in search, and your private files are never part of them." },
        { q: "What should I do if my content is stolen?", a: "Report it on Frenzsave. If it was posted on another site, use that site's copyright process. Our DMCA page explains how it works here." },
      ],
      related: ["/earn", "/earn/earn-from-exclusive-posts", "/dmca", "/earn/how-to-monetize-your-content"],
      cta: { href: START, label: "Start your Exclusive page" },
    },
  ];
}
