import { ArrowRight, BadgePercent, Download, Film, Layers, MapPin, ShieldCheck, Timer, Users } from "lucide-react";
import Link from "@/features/subsite/link";

import { Faq, OfferCards, Steps, faqLd, offerScope, type FaqItem } from "@/features/ads-site/blocks";
import { adsHeroArt, BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, Section } from "@/features/ads-site/chrome";
import { ArtHero } from "@/features/subsite/hero";
import { getAdsSiteData, usd } from "@/lib/ads-site/data";
import { getMonthlyUsers, monthlyUsersLine } from "@/lib/ads-site/monthly-users";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { SELF_SERVE } from "@/lib/ads-site/site";

/** Static, rebuilt every hour from the admin's live prices, placements, offers and the measured audience. */

const TITLE = "Frenzsave Ads — advertise to people downloading, creating and scrolling";
const DESCRIPTION =
  "Advertise on Frenzsave: banners, full-screen and video ads across the downloader, Feed, Reels, Stories and Frenz AI. Fixed prices or CPM in US dollars, location targeting and live reports.";

export const metadata = adsPageMetadata({ path: "/", title: TITLE, description: DESCRIPTION, absoluteTitle: true });

const WHY = [
  { icon: Download, title: "People with intent", body: "Visitors come to do something — save a video, make one with AI, catch up on their Feed. Your ad meets them in the middle of it, not in a list of links." },
  { icon: Layers, title: "Every format in one place", body: "In-page banners, full-screen moments, reward videos people choose to watch, and an Apps Studio listing — one account, one dashboard." },
  { icon: MapPin, title: "Target by location", body: "Run everywhere, or choose countries and cities where Frenzsave has enough measured traffic. You never pay for a view outside your area." },
  { icon: Timer, title: "Seen in full, after every download", body: "Image and video ads show for 15 to 30 seconds after a download. They can't be skipped or paused until the timer ends, and the video is only delivered once it has played. A video that isn't fully played doesn't count as a view — you never pay for one." },
  { icon: ShieldCheck, title: "A safe place for a brand", body: "Every ad and link is checked before it runs. No fake buttons, no data harvesting, no misleading claims — next to your ad or in it." },
];

const STEPS = [
  { title: "Choose", body: "Pick a placement and a length in days, or a number of views. Add countries or cities if you want." },
  { title: "Create", body: "Upload an image or a short video, write a headline and add your link. You see a live preview." },
  { title: "Pay", body: "See the exact total in US dollars, then pay on our payment partner's secure checkout." },
  { title: "Go live and measure", body: "After automatic checks the campaign starts. Views, clicks, CTR and spend update in your dashboard." },
];

function faq(trialCents: number, hasCpm: boolean): FaqItem[] {
  return [
    { q: "What is Frenzsave Ads?", a: "Frenzsave Ads is the advertising platform of Frenzsave, the video saver, AI creation studio and social app. Businesses, agencies and brands use it to show banners, full-screen ads and video ads to Frenzsave's visitors, either self-serve or through a managed campaign." },
    { q: "How much does it cost to advertise on Frenzsave?", a: `Each placement has a fixed price per campaign length${hasCpm ? ", and some placements can also be bought per 1,000 views (CPM)" : ""}. The current prices are on the pricing page, in US dollars, and you see the exact total before you pay.` },
    { q: "How do I pay?", a: "Prices are in US dollars. You pay on a secure checkout page from our payment partner, by card or bank transfer depending on your country. A campaign starts only after the payment is confirmed by the provider." },
    { q: "Can I target a country or a city?", a: "Yes. An ad shows everywhere unless you choose countries, or cities where there is enough measured traffic. People whose location can't be told only see ads with no location chosen." },
    ...(trialCents > 0 ? [{ q: "Is there an offer for new advertisers?", a: `Yes. ${usd(trialCents)} comes off your first campaign bought by days, once per account, if you have never paid for an ad on Frenzsave and your email is verified.` }] : []),
    { q: "Can an agency or a large brand run a managed campaign?", a: "Yes. Send an application with your budget, locations, placements and dates, and the Frenzsave Ads team replies with a plan. Smaller campaigns can be set up self-serve in a few minutes." },
  ];
}

export default async function AdsHome() {
  const [data, monthlyUsers] = await Promise.all([getAdsSiteData(), getMonthlyUsers()]);
  const usersLine = monthlyUsersLine(monthlyUsers);
  const items = faq(data.trialCreditCents, data.fromCpmMinor !== null);
  const topOffer = data.offers[0] ?? null;
  const showcase = data.placements.slice(0, 6);
  const hero = adsHeroArt("/");

  return (
    <>
      <JsonLd data={pageGraph({ path: "/", title: TITLE, description: DESCRIPTION, extra: [faqLd(items)] })} />

      {/* the page opens over its Blender room (owner, 2026-12-12; features/subsite/hero.tsx) */}
      <ArtHero art={hero.art} scene={hero.scene} className="pb-6 pt-12 sm:pt-20" label="Frenzsave Ads">
        {topOffer ? (
          <Link href="/offers" className="inline-flex items-center gap-2 rounded-full border border-frenz-line px-3.5 py-1.5 text-[13px] font-medium hover:bg-frenz-fill">
            <BadgePercent className="h-3.5 w-3.5 text-frenz-violet" aria-hidden />
            {topOffer.discountPercent > 0 ? `${topOffer.discountPercent}% off ${offerScope(topOffer)}` : `+${topOffer.extraDays} free days on ${offerScope(topOffer)}`}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        ) : null}
        <h1 id="hero" className="mt-6 max-w-4xl font-brand text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[4.25rem]">
          Advertise where people <span className="text-frenz-violet">download, create and scroll.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-[18px] leading-relaxed text-foreground/75">
          Frenzsave Ads puts your brand inside Frenzsave — the downloader, the Feed, Reels, Stories and Frenz AI. Book a placement in minutes at a fixed price
          {data.fromCpmMinor !== null ? " or per 1,000 views" : ""}, target the locations that matter to you, and follow every view and click live.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/apply" className={BUTTON_PRIMARY}>
            Start advertising <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          <Link href="/pricing" className={BUTTON_SECONDARY}>
            See pricing
          </Link>
        </div>
        {data.fromPackageMinor !== null || data.fromCpmMinor !== null ? (
          <p className="mt-5 text-[14px] text-muted-foreground">
            {[data.fromPackageMinor !== null ? `Campaigns from ${usd(data.fromPackageMinor)}` : null, data.fromCpmMinor !== null ? `CPM from ${usd(data.fromCpmMinor)}` : null].filter(Boolean).join(" · ")} · prices in US dollars
          </p>
        ) : null}
        {/* owner, 2026-12-05: the four measured figures are gone — one line, the number set in Admin → Ads → Monthly users */}
        {usersLine ? (
          <p className="mt-8 inline-flex items-center gap-2 rounded-full bg-frenz-fill px-4 py-2 text-[15px] font-semibold">
            <Users className="h-4 w-4 text-frenz-violet" aria-hidden />
            {usersLine}
          </p>
        ) : null}
      </ArtHero>

      <Section id="why" title="Why advertise on Frenzsave" lead="A focused audience, in moments when they are paying attention.">
        <ul className="grid gap-4 md:grid-cols-2">
          {WHY.map(({ icon: Icon, title, body }) => (
            <li key={title} className="rounded-[22px] border border-frenz-line p-6">
              <Icon className="h-5 w-5 text-frenz-violet" aria-hidden />
              <p className="mt-3 text-[16px] font-semibold">{title}</p>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </Section>

      {showcase.length ? (
        <Section id="formats" title="Advertising formats" lead="Every placement below is open for booking now. Prices include the offer running today.">
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {showcase.map((p) => {
              const cheapest = p.packages.length ? Math.min(...p.packages.map((k) => k.price)) : null;
              return (
                <li key={p.code}>
                  <Link href={`/ad-placements#${p.code}`} className="flex h-full flex-col rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
                    <span className="text-[13px] font-medium text-frenz-violet">{p.format.name.toLowerCase() !== p.name.toLowerCase() ? p.format.name : p.where.join(", ")}</span>
                    <span className="mt-1 font-brand text-[1.2rem] font-bold tracking-[-0.02em]">{p.name}</span>
                    {p.description ? <span className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-muted-foreground">{p.description}</span> : null}
                    <span className="mt-auto pt-4 text-[14px] font-semibold tabular-nums">
                      {cheapest !== null ? `From ${usd(cheapest)}` : p.cpmMinor !== null ? `${usd(p.cpmMinor)} CPM` : null}
                      {p.reachPercent !== null ? <span className="font-normal text-muted-foreground"> · reaches {p.reachPercent}% of page views</span> : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link href="/ad-placements" className="mt-5 inline-flex min-h-[2.75rem] items-center gap-1.5 text-[14.5px] font-semibold text-frenz-violet">
            All {data.placements.length} placements and their requirements <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Section>
      ) : null}

      {data.offers.length || data.trialCreditCents > 0 ? (
        <Section id="offers" title="Offers running now" lead="Applied automatically at checkout — no code to enter.">
          <OfferCards offers={data.offers.slice(0, 3)} trialCreditCents={data.trialCreditCents} />
        </Section>
      ) : null}

      <Section id="how" title="How it works" lead="Self-serve from start to finish. Most campaigns go live soon after payment.">
        <Steps steps={STEPS} />
      </Section>

      <Section id="ways" title="Two ways to advertise">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-[22px] border border-frenz-line p-6">
            <Film className="h-5 w-5 text-frenz-violet" aria-hidden />
            <p className="mt-3 text-[17px] font-semibold">Self-serve</p>
            <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">For businesses, creators and shops. Set up, pay and launch on your own in a few minutes with your Frenzsave account.</p>
            <a href={SELF_SERVE.create} className={`${BUTTON_SECONDARY} mt-5`}>
              Create a campaign
            </a>
          </div>
          <div className="rounded-[22px] border border-frenz-line p-6">
            <Users className="h-5 w-5 text-frenz-violet" aria-hidden />
            <p className="mt-3 text-[17px] font-semibold">Managed</p>
            <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">For brands and agencies with a budget, several markets or a launch date. Tell us your goal and the team plans the campaign with you.</p>
            <Link href="/apply" className={`${BUTTON_SECONDARY} mt-5`}>
              Apply for a managed campaign
            </Link>
          </div>
        </div>
      </Section>

      {data.caseStudies.length ? (
        <Section id="results" title="Advertisers on Frenzsave">
          <ul className="grid gap-4 md:grid-cols-2">
            {data.caseStudies.slice(0, 4).map((c) => (
              <li key={c.id} className="rounded-[22px] border border-frenz-line p-6">
                <p className="text-[13px] font-medium text-muted-foreground">{c.businessName}</p>
                <p className="mt-1 text-[16px] font-semibold">{c.headline}</p>
                <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted-foreground">{c.body}</p>
                {c.resultLabel ? <p className="mt-3 text-[14px] font-semibold text-frenz-violet">{c.resultLabel}</p> : null}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {/* the creator referral programme, from the old /advertise page (only while it is on — Admin → Ads → Creator referrals) */}
      {data.commissionPercent !== null && data.commissionPercent > 0 ? (
        <Section id="creators" title="Creators: earn when businesses you bring advertise">
          <div className="rounded-[22px] border border-frenz-line p-6">
            <p className="max-w-2xl text-[15px] leading-relaxed text-foreground/80">
              Share your link from Your ads on frenzsave.com. For {data.referralWindowDays} days you earn {data.commissionPercent.toLocaleString("en-US")}% of what a business you referred pays for ads, into your Exclusive balance. Free trial credit doesn&apos;t count.
            </p>
            <a href={SELF_SERVE.campaigns} className={`${BUTTON_SECONDARY} mt-5`}>
              Get your link <ArrowRight className="h-4 w-4" aria-hidden />
            </a>
          </div>
        </Section>
      ) : null}

      <Section id="faq" title="Questions advertisers ask">
        <Faq items={items} />
      </Section>

      <ClosingCta body="Start a self-serve campaign in a few minutes, or apply for a managed campaign and the Frenzsave Ads team will plan it with you." />
    </>
  );
}
