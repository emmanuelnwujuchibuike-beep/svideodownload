import { ArrowRight, BadgeCheck, BarChart3, CreditCard, Eye, Gift, ImageUp, Lock, ShieldCheck } from "lucide-react";
import { StartCampaignLink } from "@/features/ads-platform/start-campaign-link";
import type { Metadata } from "next";

import { NEU_CHIP, NEU_RAISED, PRIMARY_ACTION, SECONDARY_ACTION } from "@/components/landing/landing-classes";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { AdvertiseFormats } from "@/features/ads-platform/advertise-formats";
import { AudienceStats, CaseStudies, CreatorReferralBand, PriceTable } from "@/features/ads-platform/advertise-landing-sections";
import { AdvertiseLivePreview } from "@/features/ads-platform/advertise-live-preview";
import { AdvertisePlacementsPricing } from "@/features/ads-platform/advertise-placements-pricing";
import { ReferralCapture } from "@/features/ads-platform/referral-capture";
import { AiDisplayTitle } from "@/features/ai/design/ai-surface";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { cheapestTwoDays, trialLine, usdc } from "@/lib/ads-platform/public-offer";
import { getAdvertisePageData } from "@/lib/ads-platform/public-page";
import { AUTOMATED_VALIDATION_NOTICE } from "@/lib/ads-platform/rules";
import { jsonLd } from "@/lib/seo/json-ld";
import { withSocial } from "@/lib/seo/page-metadata";
import { cn } from "@/lib/utils";
import { fitDescription, fitTitle } from "@/lib/seo/fit";

/*
  Static, regenerated every hour, by itself and by the hourly ad housekeeping (app/api/cron/ad-housekeeping), and straight
  away when an admin changes the trial, the commission or a case study (/api/admin/ads/growth). The audience figures
  themselves are recomputed once a day. Hourly, not daily, because the page is first built on the GitHub runner, which has
  no service key: that first version carries the prices (public) but not the trial, audience or case studies, and must be
  replaced on the live server soon after every deploy. A visit reads no cookie and makes no
  database call: the prices, the audience and the case studies are in the HTML. The formats and placements islands still
  read the live catalog after paint, as before.
*/
export const revalidate = 3600;

export const metadata: Metadata = withSocial({
  title: fitTitle("Advertise on Frenzsave — prices, audience and a free first campaign"),
  /* Owner 2026-10-09 asked for "reach millions of users globally". The global reach is
     said; the "millions" figure waits for a measured source (reality-ledger rule). */
  description: fitDescription("Promote your business to Frenzsave users. See daily prices in US dollars, preview your ad in the Feed and Reels, target by location and track impressions, clicks and spend."),
  alternates: { canonical: "/advertise" },
});

const STEPS = [
  { icon: ImageUp, title: "Create", body: "Pick where your ad shows and for how many days, choose locations if you want, then upload an image or short video. You see a live preview before anything else." },
  { icon: CreditCard, title: "Pay", body: `You see the exact total in US dollars before you pay, with no hidden fees. ${AUTOMATED_VALIDATION_NOTICE}` },
  { icon: BarChart3, title: "Track results", body: "Your dashboard shows impressions, clicks, click-through rate and spend, by slot and by day. When the campaign ends we send you a summary with a one-tap Run again." },
];

const TRUST = [
  { icon: Lock, title: "No data theft", body: "Ads may never ask for passwords, codes or card details." },
  { icon: ShieldCheck, title: "Safe destinations", body: "Every link is checked. Shortened and blocked links are refused." },
  { icon: Eye, title: "Honest ads", body: "No fake buttons, fake urgency or misleading claims." },
];

/**
 * §43 FAQ (owner, 2026-10-08; extended 2026-11-06). Answers describe how the platform actually works: a server-confirmed
 * USD price, payment confirmed by the provider's webhook before anything goes live, automated validation, refunds through
 * the payment provider. The trial answer only exists while the trial does, and states the live amount.
 */
function adFaq(trialCents: number): { q: string; a: string; link?: { href: string; label: string } }[] {
  return [
    {
      q: "How do I pay?",
      a: "Prices are in US dollars. You pay on a secure checkout page from our payment partner, by card or bank transfer depending on your country, and the checkout may show the amount in your local currency. Nothing is charged until you confirm there, and your campaign starts only after our server has confirmed the payment with the provider.",
    },
    {
      q: "How quickly does my ad go live?",
      a: "Usually right after payment. Your ad goes live automatically once the payment is confirmed and it passes our automated validation and safety checks. If something needs a closer look, or the campaign uses the free trial credit, our team reviews it first and lets you know.",
    },
    ...(trialCents > 0
      ? [
          {
            q: "Is there a free trial?",
            a: `Yes. If you have never paid for an ad on Frenzsave and your email is verified, ${usdc(trialCents)} comes off your first campaign bought by days. It is once per account and per email or phone number.`,
          },
        ]
      : []),
    {
      q: "Can I choose where my ad shows?",
      a: "Yes. Your ad shows in every location unless you choose countries, or cities where we have enough data. People whose location we can't tell only see ads with no location chosen, so you never pay for a view outside your area.",
    },
    {
      q: "Can I get a refund?",
      a: "If your ad is refused before it starts, or a payment problem occurs, contact support and we will help. Refunds are returned through the payment provider you paid with.",
    },
    {
      q: "What can't I advertise?",
      a: "Scams and fraud, phishing, anything that asks people for passwords, one-time codes or card details, malicious or deceptive links, misleading claims or fake buttons, and any content prohibited by law or by Frenzsave policy. The Advertising Rules list everything.",
      link: { href: "/advertise/rules", label: "Read the Advertising Rules" },
    },
    {
      q: "Do I need a Frenzsave account?",
      a: "Only to upload your ad and pay, so the campaign belongs to you. You can explore formats, places and prices without one.",
    },
  ];
}

export default async function AdvertisePage() {
  const data = await getAdvertisePageData();
  const from = data.sheet.fromPerDayCents;
  const trial = trialLine(data.trialCreditCents, cheapestTwoDays(data.sheet));
  const faq = adFaq(data.trialCreditCents);

  return (
    <>
      <SiteHeader />
      <ReferralCapture />
      <main className="bg-background">
        <div className="mx-auto w-full max-w-3xl px-4 pb-24 pt-[calc(var(--frenz-safe-top)+5.5rem)] sm:px-6 sm:pt-[calc(var(--frenz-safe-top)+7rem)]">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-[12px] font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200">
            <BadgeCheck className="h-3.5 w-3.5" aria-hidden /> Frenzsave Ads
          </p>
          {/* the "from" price is the live catalog's lowest per day, never a fixed number */}
          <AiDisplayTitle title="Advertise on" highlight="Frenzsave" tail={from !== null ? `from ${usdc(from)}/day` : undefined} stack className="mt-4" />
          <p className="mt-3 max-w-md text-[16px] font-medium leading-relaxed text-foreground/80">
            Reach people who are downloading, creating, scrolling, chatting and posting on Frenzsave. Set up an ad in a few minutes.
          </p>
          {trial ? (
            <p className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-emerald-50 px-3.5 py-2 text-[14px] font-semibold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
              <Gift className="h-4 w-4 shrink-0" aria-hidden /> New advertiser? {trial}
            </p>
          ) : null}
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            {/* a referred visitor who is not signed in signs in first, in the guest-download sheet (owner, 2026-11-29) */}
            <StartCampaignLink className={PRIMARY_ACTION}>
              Start a campaign <ArrowRight className="h-4 w-4" aria-hidden />
            </StartCampaignLink>
            <TapOnceLink href="/advertise/rules" prefetch={false} className={SECONDARY_ACTION}>
              Advertising Rules
            </TapOnceLink>
          </div>
          {/*
            §10/§44 (owner, 2026-10-08): say up front when an account comes in, so
            the sign-in is never a surprise. The application keeps every choice in
            the browser and the sign-in returns straight to it (next=/advertise/create).
          */}
          <p className="mt-3 text-[13px] leading-snug text-muted-foreground">
            No account needed to explore formats, places and prices. You&apos;ll sign in with your Frenzsave account when you upload your ad — your choices are kept.
          </p>
          <TapOnceLink href="/advertise/campaigns" className="mt-1 inline-flex min-h-[2.75rem] items-center text-[13.5px] font-semibold text-indigo-700 dark:text-indigo-300">
            My campaigns →
          </TapOnceLink>

          <PriceTable sheet={data.sheet} />

          <AudienceStats audience={data.audience} />

          <section className="mt-12" aria-labelledby="preview">
            <h2 id="preview" className="font-brand text-[1.35rem] font-bold tracking-[-0.03em]">
              See your ad before you start
            </h2>
            <p className="mt-1.5 text-[14px] text-muted-foreground">Type your words and pick a picture: this is how it looks in the Feed and in Reels.</p>
            <div className={`mt-4 rounded-[22px] p-4 ${NEU_RAISED}`}>
              <AdvertiseLivePreview />
            </div>
          </section>

          <section className="mt-12" aria-labelledby="how">
            <h2 id="how" className="font-brand text-[1.35rem] font-bold tracking-[-0.03em]">
              How it works
            </h2>
            <ol className="mt-4 grid gap-3 sm:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className={`flex gap-3.5 rounded-[22px] p-4 sm:flex-col ${NEU_RAISED}`}>
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] text-frenz-violet ${NEU_CHIP}`} aria-hidden>
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold">
                      <span className="mr-1.5 tabular-nums text-indigo-600">{i + 1}.</span>
                      {title}
                    </p>
                    <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* §13–§16: where ads appear, with measured reach — the admin's live configuration, never hard-coded */}
          <div className="mt-12">
            <AdvertisePlacementsPricing showDurations={false} />
          </div>

          <section className="mt-12" aria-labelledby="formats">
            <h2 id="formats" className="font-brand text-[1.35rem] font-bold tracking-[-0.03em]">
              Ad formats and creative requirements
            </h2>
            <p className="mt-1.5 text-[14px] text-muted-foreground">Sizes, limits and prices shown here are always the current ones.</p>
            <div className="mt-4">
              <AdvertiseFormats />
            </div>
          </section>

          <CaseStudies items={data.caseStudies} />

          <section className="mt-12" aria-labelledby="trust">
            <h2 id="trust" className="font-brand text-[1.35rem] font-bold tracking-[-0.03em]">
              Safe for the people who see your ad
            </h2>
            <ul className="mt-4 grid gap-3 sm:grid-cols-3">
              {TRUST.map(({ icon: Icon, title, body }) => (
                <li key={title} className={`rounded-[22px] p-4 ${NEU_RAISED}`}>
                  <Icon className="h-5 w-5 text-indigo-600" aria-hidden />
                  <p className="mt-2 text-[14.5px] font-semibold">{title}</p>
                  <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{body}</p>
                </li>
              ))}
            </ul>
          </section>

          <CreatorReferralBand percent={data.commissionPercent} windowDays={data.referralWindowDays} />

          <section className="mt-12" aria-labelledby="faq">
            <h2 id="faq" className="font-brand text-[1.35rem] font-bold tracking-[-0.03em]">
              Questions advertisers ask
            </h2>
            <div className={`mt-4 divide-y divide-frenz-line rounded-[22px] ${NEU_RAISED}`}>
              {faq.map(({ q, a, link }) => (
                <details key={q} className="group px-4 py-3">
                  <summary className="flex min-h-[2.75rem] cursor-pointer list-none items-center justify-between gap-3 text-[14.5px] font-semibold [&::-webkit-details-marker]:hidden">
                    {q}
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
                  </summary>
                  <p className="pb-1 text-[13.5px] leading-relaxed text-muted-foreground">{a}</p>
                  {link ? (
                    <TapOnceLink href={link.href} className="inline-flex min-h-[2.75rem] items-center text-[13.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                      {link.label} →
                    </TapOnceLink>
                  ) : null}
                </details>
              ))}
            </div>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: jsonLd({
                  "@context": "https://schema.org",
                  "@type": "FAQPage",
                  mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
                }),
              }}
            />
          </section>

          <div className="relative mt-12 overflow-hidden rounded-[28px] bg-[linear-gradient(150deg,#15162A_0%,#221B4E_60%,#2E1C66_100%)] p-6 text-white shadow-[0_24px_48px_rgba(20,16,60,.28),inset_0_1px_0_rgba(255,255,255,.1)]">
            <p className="font-brand text-[1.3rem] font-bold tracking-[-0.03em]">Ready when you are</p>
            <p className="mt-1 text-[14px] text-white/85">{trial ? `${trial} ` : ""}Use the Frenzsave account you already have — or create one in a minute.</p>
            {/* on the dark band the ink button inverts to white, as on the landing's app band */}
            <StartCampaignLink className={cn(PRIMARY_ACTION, "mt-4 bg-white text-frenz-ink shadow-none dark:bg-white dark:text-[#12111A]")}>
              Start a campaign <ArrowRight className="h-4 w-4" aria-hidden />
            </StartCampaignLink>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
