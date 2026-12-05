import { ArrowRight, Bell, CalendarClock, EyeOff, Film, Landmark, Layers, Link2, Lock, RefreshCcwDot, ShieldCheck, Wallet } from "lucide-react";
import Link from "@/features/subsite/link";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, Section, START } from "@/features/exclusive-site/chrome";
import { GuideCards } from "@/features/exclusive-site/guide";
import { BlurLevels, BlurSlider, LockedCard, UnlockedCard } from "@/features/exclusive-site/illustrations";
import { GuideFaq, faqLd } from "@/features/ai-site/guide";
import { subscriptionCharge, usd, withdrawalSplit } from "@/lib/creator/membership/engine";
import { exclusivePageGraph, exclusivePageMetadata } from "@/lib/exclusive-site/seo";
import { MAIN_SITE_URL } from "@/lib/exclusive-site/site";
import { getLandingSettings } from "@/lib/landing/settings";
import { liveEarnGuides } from "@/lib/seo/earn-facts";
import { BLUR_CLIP_WIDTH_FOR, BLUR_STILL_WIDTH_FOR } from "@/lib/sub/blur-level";

/*
  exclusive.frenzsave.com — the creator-monetization page that was frenzsave.com/earn (owner SEO brief 2026-10-11; moved
  2026-12-05, "Earn site, /earn moves"), with what the owner asked for next: "more of exclusive explanation and how
  exclusive feed is shown, and how is blurred and how the design is".

  Rebuilt hourly from the live settings, like every subsite page: the Exclusive rules (fees, price bounds, minimum
  withdrawal, period) are read through the service-role settings read — no cookie, no request data. So the fees on this
  page are always the ones checkout charges. No script.

  🔴 Truth rule. Frenzsave's real fee model is NOT a single cut of what a subscriber pays. The subscriber pays the
  creator's price PLUS a purchase fee, and a withdrawal fee comes out when the creator withdraws
  (lib/creator/membership/engine.ts). So "keep N %" is said of the PRICE YOU SET, never of "subscription revenue", and the
  subscriber's fee is shown, not hidden. No earnings, counts or testimonials. The feed and blur pictures are
  illustrations (features/exclusive-site/illustrations.tsx) — never a member's post.

  Every "Start earning" goes to frenzsave.com/earn/start (a handler that signs the visitor in, then opens their own
  Exclusive setup) — a plain <a>, the session lives on frenzsave.com.
*/

const TITLE = "Frenz Exclusive — Earn From Exclusive Posts, Free to Start";
const EXAMPLE_PRICES = [300, 500, 1000, 2000];
/** The price the feed illustration shows a subscription at (before the service fee). */
const CARD_PRICE = 500;
const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

const descriptionFor = (keep: number) =>
  `Monetise your content for free with Frenz Exclusive. Set a monthly price, post photos and videos only subscribers can open, keep ${pct(keep)} of your price and withdraw to your bank.`;

export async function metadata() {
  const keep = 100 - (await getLandingSettings()).frenzRewards.sub.withdrawalFeePercent;
  return exclusivePageMetadata({ path: "/", title: TITLE, description: descriptionFor(keep), absoluteTitle: true });
}

export default async function ExclusiveHome() {
  const [sub, guides] = await Promise.all([getLandingSettings().then((s) => s.frenzRewards.sub), liveEarnGuides()]);
  const earnGuides = guides.filter((g) => g.path.startsWith("/earn/"));
  // 0316: a new payment waits this long before it can be withdrawn
  const subHold = sub.holdWorkingHours > 0 ? `${sub.holdWorkingHours} working hours after a payment` : "as soon as a payment is verified";
  const buyFee = sub.purchaseFeePercent;
  const outFee = sub.withdrawalFeePercent;
  const keep = 100 - outFee;
  const ten = { charge: subscriptionCharge(1000, buyFee), out: withdrawalSplit(1000, outFee) };
  const examples = EXAMPLE_PRICES.map((p) => ({ price: p, pays: subscriptionCharge(p, buyFee).totalCents, keeps: withdrawalSplit(p, outFee).netCents }));
  const cardPrice = usd(subscriptionCharge(CARD_PRICE, buyFee).totalCents);

  const FAQ: { q: string; a: string }[] = [
    {
      q: "How can I earn money from my content on Frenzsave?",
      a: `Turn on Frenz Exclusive, Frenzsave's paid subscriptions. You set a monthly price, post photos and videos that only your paying subscribers can open, and share your subscribe link with your followers. Each payment gives a subscriber ${sub.periodDays} days of access, and the money goes into your Exclusive balance, which you withdraw to your bank.`,
    },
    {
      q: "How do Frenzsave paid subscriptions work?",
      a: `A follower opens your profile, taps Subscribe and pays your price plus a ${pct(buyFee)} service fee through our secure checkout. Once the payment is confirmed, they can open your subscriber-only posts for ${sub.periodDays} days. To keep access after that, they pay again.`,
    },
    {
      q: "What does someone who has not subscribed see?",
      a: "A locked card in the exclusive feed and on your profile: your name, a heavily blurred preview of the post with a lock, the number of posts they would unlock, and your price. Never the caption, never the original file, and never a link to it.",
    },
    {
      q: "Can I choose how blurred my locked posts look?",
      a: `Yes, for every post. When you post, drag the blur slider from Light to Strong; Medium is the default. Light lets shapes and movement show, Strong shows only colour and light. Whatever you choose, the public preview is made from a tiny copy (${BLUR_STILL_WIDTH_FOR.medium} pixels wide for a photo at Medium, ${BLUR_STILL_WIDTH_FOR.light} at Light), so the detail is not in it to recover.`,
    },
    {
      q: "What does Frenzsave charge?",
      a: `Your subscriber pays a ${pct(buyFee)} service fee on top of your price, so the full price you set goes into your Exclusive balance. When you withdraw, a ${pct(outFee)} withdrawal fee is taken from the amount you withdraw, and a flat fee from ${usd(sub.flatFees.underCents)} comes from your balance on top. You keep ${pct(keep)} of the price you set, before the flat fee. Refunds and payment disputes can reverse earnings.`,
    },
    {
      q: "How much do I receive from a $10 subscription?",
      a: `If your price is $10.00, your subscriber pays ${usd(ten.charge.totalCents)} (${usd(ten.charge.feeCents)} of that is the service fee) and ${usd(1000)} goes into your Exclusive balance. When you withdraw it, the ${pct(outFee)} withdrawal fee is ${usd(ten.out.feeCents)}, and ${usd(ten.out.netCents)} is paid to your bank. This is an illustration of the fee arithmetic, not a promise of earnings.`,
    },
    {
      q: "Can subscribers screenshot my exclusive posts?",
      a: "No website or app can fully stop screenshots or screen recording on every device. Frenzsave makes it harder: posts are covered when the app is in the background, saving and downloading are switched off, and a light watermark shows the viewer's @handle. On computers, a screenshot taken with a keyboard shortcut is reported to you. Phones don't report screenshots to web apps, so those are not detected.",
    },
    {
      q: "Do I need an account to set up subscriptions?",
      a: "You need a free Frenzsave account to set a price, publish exclusive posts and receive payouts. You can read everything on this site without one. When you tap Start earning, you sign in or create an account and land straight on your setup.",
    },
    {
      q: "How do I get paid?",
      a: `Save a bank account once and withdraw from your Exclusive balance, ${subHold}. In Nigeria, payouts go straight to your bank through Paystack or Flutterwave, and you can turn on automatic withdrawal so new earnings are sent as they arrive. Outside Nigeria, withdraw to a bank account (with its SWIFT code) or PayPal, and our team sends it after a quick review. The minimum withdrawal is ${usd(sub.minWithdrawalCents)}.`,
    },
    {
      q: "Are subscription earnings guaranteed?",
      a: "No. What you earn depends on how many people choose to subscribe and keep paying. The examples on this site show how the fees work out on a given price. They are not a forecast of what you will earn.",
    },
    {
      q: "How is Frenzsave different from other creator subscription platforms?",
      a: "Many creators compare platforms such as Patreon or OnlyFans. Their fees and rules change, so we don't publish comparisons of other services. What Frenzsave charges is stated in full on this page. Your Exclusive page also sits inside a social app your followers already use, alongside your public posts, reels and chat. All content must follow Frenzsave's terms.",
    },
  ];

  /** What Exclusive is, in four parts. */
  const what = [
    { icon: Lock, title: "Posts only subscribers open", body: "Photos and videos kept in private storage, apart from your public posts. They are never in search or your public feed, and have no public link." },
    { icon: Layers, title: "Their own feed", body: "Subscribers find your exclusive posts in the Exclusive tab of the Feed and on your profile, next to the creators they follow." },
    { icon: RefreshCcwDot, title: "One payment, no surprise renewals", body: `Each payment opens everything you post for ${sub.periodDays} days. It does not renew automatically; to keep access, a subscriber pays again.` },
    { icon: Wallet, title: "Your balance, your bank", body: "Every payment goes into your Exclusive balance. You withdraw it to your bank, or turn on automatic withdrawal in Nigeria." },
  ];

  /** Each part of the locked card, top to bottom (features/sub/exclusive-feed.tsx LockedPreviewCard). */
  const anatomy = [
    { title: "You, and your profile", body: "Your name, when you posted, and View profile, which opens your Exclusive tab." },
    { title: "The blurred preview", body: "A tiny copy of the post under a blur. A video plays blurred, so the movement shows while the picture does not." },
    { title: "What it is", body: "Photo or Video, 18+ when you mark it so, and how many posts a subscription unlocks." },
    { title: "Subscribers only", body: "One lock in the middle, and what subscribing unlocks." },
    { title: "Your price and period", body: `The total the subscriber pays, service fee included, and that it does not renew. Subscribe opens the checkout.` },
  ];

  const features = [
    { icon: Wallet, title: "Your own monthly price", body: `Choose any price from ${usd(sub.minPriceCents)} to ${usd(sub.maxPriceCents)}. Each payment gives ${sub.periodDays} days of access.` },
    { icon: Link2, title: "A link to share", body: "Your subscribe link opens your Exclusive tab on your profile. Share it anywhere you have followers." },
    { icon: Bell, title: "New-subscriber alerts", body: "A notification and an email each time someone subscribes or joins your community." },
    { icon: Landmark, title: "Withdraw to your bank", body: "Paid out through Paystack or Flutterwave to a saved account, with optional automatic withdrawal." },
    { icon: EyeOff, title: "Deterrents against copying", body: "No saving or downloading, a cover when the app is hidden, and a watermark with the viewer's @handle." },
    { icon: Film, title: "Photos and videos", body: "Post single photos, albums and videos. A locked video plays blurred in the feed, so people see there is something to unlock." },
  ];

  const steps = [
    { title: "Create an account or sign in", body: "Free, with the Frenzsave account you already have or a new one." },
    { title: "Open your Exclusive setup", body: "Start earning takes you straight to it on your profile." },
    { title: "Set your monthly price", body: "Your subscribers see your price plus the service fee before they pay." },
    { title: "Post subscriber-only content", body: "Add photos and videos to your Exclusive tab and choose how blurred each one looks to everyone else." },
    { title: "Get paid", body: "Share your link. Payments land in your Exclusive balance, and you withdraw them from there." },
  ];

  const card = "rounded-[22px] border border-frenz-line";

  return (
    <>
      <JsonLd data={exclusivePageGraph({ path: "/", title: TITLE, description: descriptionFor(keep), crumb: "Frenz Exclusive", extra: [faqLd(FAQ)] })} />

      {/* ── Hero ── */}
      <section aria-labelledby="hero" className="grid items-center gap-10 pb-6 pt-12 sm:pt-20 lg:grid-cols-[1.15fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Frenz Exclusive
          </p>
          <h1 id="hero" className="mt-4 max-w-3xl font-brand text-[2.5rem] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[4rem]">
            Earn from your <span className="text-frenz-violet">exclusive posts.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[18px] leading-relaxed text-foreground/75">
            Turn your followers into paying subscribers. Set a monthly price, post photos and videos only they can open, and keep {pct(keep)} of the price you set when you withdraw.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={START.href} className={BUTTON_PRIMARY}>
              {START.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </a>
            <Link href="/#feed" className={BUTTON_SECONDARY}>
              See how it looks
            </Link>
          </div>
          <p className="mt-3 text-[13.5px] text-muted-foreground">Free to set up. You only pay fees when you earn.</p>
        </div>
        <div className="mx-auto w-full max-w-[380px]">
          <LockedCard price={cardPrice} periodDays={sub.periodDays} posts={12} />
        </div>
      </section>

      {/* ── What it is ── */}
      <Section id="what" title="What Frenz Exclusive is" lead="Paid subscriptions for creators, inside the Frenzsave app your followers already use. You decide what is public and what is for subscribers only.">
        <ul className="grid gap-4 sm:grid-cols-2">
          {what.map(({ icon: Icon, title, body }) => (
            <li key={title} className={`flex gap-4 p-5 ${card}`}>
              <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-frenz-violet/10 text-frenz-violet">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[16px] font-semibold">{title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      {/* ── How the feed shows it ── */}
      <Section
        id="feed"
        title="How the exclusive feed shows your posts"
        lead="Members find exclusive posts in the Exclusive tab of the Feed, beside For You, Following and Reels, and on your profile. Someone who has not subscribed sees a locked card; a subscriber sees the post itself."
      >
        <div className="grid gap-8 lg:grid-cols-[1fr_1fr_1.1fr]">
          <div className="mx-auto w-full max-w-[380px]">
            <LockedCard price={cardPrice} periodDays={sub.periodDays} posts={12} />
          </div>
          <div className="mx-auto w-full max-w-[380px]">
            <UnlockedCard />
          </div>
          <div>
            <h3 className="text-[17px] font-semibold">The locked card, top to bottom</h3>
            <ol className="mt-4 space-y-3.5">
              {anatomy.map((a, i) => (
                <li key={a.title} className="flex gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-frenz-fill font-brand text-[13px] font-bold tabular-nums text-frenz-violet">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{a.title}</span>
                    <span className="mt-0.5 block text-[14px] leading-relaxed text-muted-foreground">{a.body}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-6 text-[14px] leading-relaxed text-muted-foreground">
              A tap on a locked card opens it full screen in Reels, still blurred, where people swipe on through your other locked posts. In the feed, members also see the creators they subscribe to, and Creators to try, each with a Preview.
            </p>
            <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">
              Once someone subscribes, your posts open in the feed like any other post, with your caption, but with no share, save or download, and their own @handle lightly across the picture.
            </p>
          </div>
        </div>
      </Section>

      {/* ── How the blur works ── */}
      <Section
        id="blur"
        title="How the blur works"
        lead="You choose, for every post, how much of it shows to people who have not subscribed. The blur is not a filter over your original: the public preview is a tiny copy, so the detail is simply not there."
      >
        <BlurLevels />
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <BlurSlider />
          <ul className="space-y-3 text-[15px] leading-relaxed text-foreground/85">
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">Drag to choose.</strong> When you post, the blur slider goes from Light on the left to Strong on the right. Medium is where it starts.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">The preview is made tiny.</strong> Our server stores a {BLUR_STILL_WIDTH_FOR.medium}-pixel-wide photo and a {BLUR_CLIP_WIDTH_FOR.medium}-pixel-wide video for Medium and Strong, {BLUR_STILL_WIDTH_FOR.light} and{" "}
                {BLUR_CLIP_WIDTH_FOR.light} pixels for Light. That is all anyone who has not subscribed ever receives.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">The blur on top is only the look.</strong> It smooths the tiny copy across the card. Taking it away still leaves only that tiny copy, never your post.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">Your original stays private.</strong> It opens only for a subscriber, checked by our server each time, through a link that expires within minutes.
              </span>
            </li>
          </ul>
        </div>
        <p className="mt-6 text-[12.5px] text-muted-foreground">The pictures in this section are an illustration, made the same way the app makes a real preview.</p>
      </Section>

      {/* ── Fees ── */}
      <Section id="fees" title="Your content. Your audience. Your earnings." lead="Here is exactly what Frenzsave charges.">
        <div className={`overflow-hidden p-5 sm:p-6 ${card}`}>
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="font-brand text-[clamp(3rem,14vw,4.25rem)] font-bold leading-none tracking-[-0.05em] text-frenz-violet">{pct(keep)}</p>
              <p className="mt-1.5 text-[14px] font-semibold">of your price is yours</p>
            </div>
            <div className="text-right">
              <p className="font-brand text-[2rem] font-bold leading-none tracking-[-0.04em] text-muted-foreground">{pct(outFee)}</p>
              <p className="mt-1.5 text-[13px] text-muted-foreground">withdrawal fee</p>
            </div>
          </div>
          <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-frenz-fill" role="img" aria-label={`${pct(keep)} to the creator, ${pct(outFee)} withdrawal fee`}>
            <span className="h-full bg-frenz-violet" style={{ width: `${keep}%` }} />
          </div>
          <ul className="mt-5 space-y-2.5 text-[14px] leading-relaxed">
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">Your subscriber pays a {pct(buyFee)} service fee on top of your price.</strong> The full price you set goes into your Exclusive balance.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span>
                <strong className="font-semibold">A {pct(outFee)} fee comes out when you withdraw.</strong> A flat fee from {usd(sub.flatFees.underCents)} per withdrawal also comes from your balance.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-frenz-violet" />
              <span className="text-muted-foreground">Refunds and payment disputes can reverse earnings, and taxes are your responsibility where they apply.</span>
            </li>
          </ul>
        </div>

        <div className={`mt-4 overflow-x-auto ${card}`}>
          <table className="w-full text-left text-[14px]">
            <caption className="px-5 pt-4 text-left text-[13px] font-semibold text-muted-foreground">Illustrative, per subscription. Not a forecast of earnings.</caption>
            <thead>
              <tr className="border-b border-frenz-line text-[12px] uppercase tracking-wider text-muted-foreground">
                <th scope="col" className="px-5 py-3 font-semibold">
                  Your price
                </th>
                <th scope="col" className="px-3 py-3 font-semibold">
                  Subscriber pays
                </th>
                <th scope="col" className="px-5 py-3 text-right font-semibold">
                  You keep
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {examples.map((e) => (
                <tr key={e.price} className="border-b border-frenz-line last:border-0">
                  <td className="px-5 py-3 font-semibold">{usd(e.price)}</td>
                  <td className="px-3 py-3 text-muted-foreground">{usd(e.pays)}</td>
                  <td className="px-5 py-3 text-right font-bold text-frenz-violet">{usd(e.keeps)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* ── Features ── */}
      <Section id="features" title="Everything you need to sell exclusive content">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, body }) => (
            <li key={title} className={`flex gap-3.5 p-4 ${card}`}>
              <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-frenz-violet/10 text-frenz-violet">
                <Icon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold">{title}</h3>
                <p className="mt-1 text-[13.5px] leading-snug text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      {/* ── How it works ── */}
      <Section id="how-it-works" title="How to start">
        <ol className="grid gap-3 lg:grid-cols-5">
          {steps.map((s, i) => (
            <li key={s.title} className={`flex items-start gap-4 p-4 lg:flex-col lg:gap-3 ${card}`}>
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground font-brand text-[15px] font-bold text-background">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold">{s.title}</h3>
                <p className="mt-0.5 text-[13.5px] leading-snug text-muted-foreground">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 flex items-start gap-2 text-[13.5px] leading-snug text-muted-foreground">
          <CalendarClock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> Nigerian banks are paid through Paystack or Flutterwave, usually instantly. Creators in other countries withdraw to a bank account or PayPal, paid by our team after a quick review.
        </p>
        <div className={`mt-6 flex gap-4 p-5 ${card}`}>
          <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-frenz-violet" aria-hidden />
          <div>
            <h3 className="text-[16px] font-semibold">Exclusive means exclusive</h3>
            <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">
              Exclusive posts are never in search or on this site, and there is no public link to one. Access is checked by our server each time a post is opened, and media links expire within minutes. No website can stop every screenshot, and we don&apos;t claim to. The questions below explain what we do instead.
            </p>
          </div>
        </div>
      </Section>

      {/* ── Guides ── */}
      <Section id="guides" title="Guides for creators">
        <GuideCards guides={earnGuides} />
      </Section>

      {/* ── FAQ ── */}
      <Section id="faq" title="Questions creators ask">
        <GuideFaq items={FAQ} />
        <p className="mt-4 text-[14px]">
          More in the{" "}
          <a href={`${MAIN_SITE_URL}/help`} className="font-semibold text-frenz-violet underline-offset-2 hover:underline">
            Help Center
          </a>{" "}
          and our{" "}
          <a href={`${MAIN_SITE_URL}/terms`} className="font-semibold text-frenz-violet underline-offset-2 hover:underline">
            Terms
          </a>
          .
        </p>
      </Section>

      <ClosingCta body="Use the Frenzsave account you already have, or create one in a minute." primary={START} />
    </>
  );
}
