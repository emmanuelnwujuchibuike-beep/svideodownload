import { Check, Lightbulb, MapPin } from "lucide-react";

import Link from "@/features/subsite/link";
import { Faq, Steps, faqLd, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { getAdsSiteData, usd, type AdsSiteData } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { AD_TOPICS_HUB } from "@/lib/ads-site/topic-slugs";
import { adTopicPath, relatedTopics, TOPIC_GROUPS, type AdTopic } from "@/lib/ads-site/topics";

/**
 * One keyword page of ad.frenzsave.com (lib/ads-site/topics.ts): its own heading, reasons, tips and questions, then
 * the live prices and placements every page shares — read from the catalog, never typed in.
 */

export const topicMetadata = (t: AdTopic) => adsPageMetadata({ path: adTopicPath(t.slug), title: t.title, description: t.description });

/** The steps, worded for what the page is about. */
function stepsFor(t: AdTopic) {
  const place =
    t.group === "location"
      ? { title: t.countries && t.countries.length > 1 ? "Add your places" : "Choose where it shows", body: t.slug === "global-advertising" ? "Leave the location empty: the ad can show in every country." : "Add countries, then narrow any of them to a region or a city — up to 20 places." }
      : t.group === "interest"
        ? { title: "Write it in your customers' words", body: "Your headline, description, brand and link are read for topics — use the words your customers use, and the ad is matched to people who save those videos." }
        : { title: "Pick the placement", body: "Choose the placement and the format that suit the ad — or All slots to be in every rotation." };
  return [
    { title: "Prepare your ad", body: "An image or a short video, a headline, a short description and the link people will open." },
    place,
    { title: "Choose days or views", body: "A fixed number of days at one price, or a number of views at a price per 1,000." },
    { title: "Pay and go live", body: "Pay on our payment partner's secure checkout. The ad is checked automatically and starts when it passes." },
  ];
}

function LivePrices({ data }: { data: AdsSiteData }) {
  if (!data.open || (data.fromPackageMinor === null && data.fromCpmMinor === null)) {
    return (
      <p className="text-[15px] text-muted-foreground">
        Today&apos;s prices are on the <Link href="/pricing" className="font-semibold text-frenz-violet">pricing page</Link>.
      </p>
    );
  }
  return (
    <div>
      <dl className="grid gap-4 sm:grid-cols-3">
        {data.fromPackageMinor !== null ? (
          <div className="rounded-[22px] border border-frenz-line p-6">
            <dt className="text-[13.5px] text-muted-foreground">Campaigns from</dt>
            <dd className="mt-1 font-brand text-[1.8rem] font-bold tracking-[-0.03em] tabular-nums">{usd(data.fromPackageMinor)}</dd>
          </div>
        ) : null}
        {data.fromCpmMinor !== null ? (
          <div className="rounded-[22px] border border-frenz-line p-6">
            <dt className="text-[13.5px] text-muted-foreground">Views from, per 1,000</dt>
            <dd className="mt-1 font-brand text-[1.8rem] font-bold tracking-[-0.03em] tabular-nums">{usd(data.fromCpmMinor)}</dd>
          </div>
        ) : null}
        {data.trialCreditCents > 0 ? (
          <div className="rounded-[22px] border border-frenz-line p-6">
            <dt className="text-[13.5px] text-muted-foreground">First-campaign credit</dt>
            <dd className="mt-1 font-brand text-[1.8rem] font-bold tracking-[-0.03em] tabular-nums">{usd(data.trialCreditCents)}</dd>
          </div>
        ) : null}
      </dl>
      {data.placements.length ? (
        <p className="mt-5 text-[14.5px] leading-relaxed text-muted-foreground">
          Open for booking today: {data.placements.map((p) => p.name).join(", ")}.{" "}
          <Link href="/ad-placements" className="font-semibold text-frenz-violet">See every placement</Link>
        </p>
      ) : null}
    </div>
  );
}

export default async function TopicView({ topic: t }: { topic: AdTopic }) {
  const data = await getAdsSiteData();
  const path = adTopicPath(t.slug);
  const steps = stepsFor(t);
  const faq: FaqItem[] = [
    ...t.faq,
    { q: "How are views and clicks counted?", a: "A view needs at least half of the ad on screen for one continuous second. Automated, repeated and accidental activity is filtered out — the Advertising guide has the full policy." },
  ];
  const related = relatedTopics(t);
  const Icon = t.group === "location" ? MapPin : Lightbulb;
  return (
    <>
      <JsonLd
        data={pageGraph({
          path,
          title: t.title,
          description: t.description,
          extra: [
            faqLd(faq),
            { "@type": "HowTo", name: t.h1, step: steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.body })) },
          ],
        })}
      />
      <PageIntro page={`/${t.slug}`} group={t.group} label={t.h1} eyebrow={TOPIC_GROUPS[t.group].title} title={t.h1} lead={<p>{t.lead}</p>} />

      <Section id="why" title={`Why Frenzsave for ${t.keyword}`}>
        <div className="grid gap-4 md:grid-cols-2">
          {t.why.map((p) => (
            <div key={p.slice(0, 32)} className="rounded-[22px] border border-frenz-line p-6">
              <Icon className="h-5 w-5 text-frenz-violet" aria-hidden />
              <p className="mt-3 text-[15px] leading-relaxed">{p}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="steps" title="How to start">
        <Steps steps={steps} />
      </Section>

      <Section id="tips" title={`Tips for ${t.keyword}`}>
        <ul className="grid gap-3">
          {t.tips.map((tip) => (
            <li key={tip} className="flex gap-3 text-[15px] leading-relaxed">
              <Check className="mt-1 h-4 w-4 shrink-0 text-frenz-violet" aria-hidden />
              {tip}
            </li>
          ))}
        </ul>
      </Section>

      <Section id="prices" title="Today's prices" lead="Read from the live catalog, with current offers applied. All prices in US dollars.">
        <LivePrices data={data} />
      </Section>

      <Section id="faq" title="Questions">
        <Faq items={faq} />
      </Section>

      {related.length ? (
        <Section id="related" title="Related">
          <ul className="flex flex-wrap gap-2">
            {related.map((r) => (
              <li key={r.slug}>
                <Link href={adTopicPath(r.slug)} className="inline-block rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-medium hover:bg-frenz-fill">
                  {r.h1}
                </Link>
              </li>
            ))}
            <li>
              <Link href={AD_TOPICS_HUB} className="inline-block rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-semibold text-frenz-violet hover:bg-frenz-fill">
                All advertising solutions
              </Link>
            </li>
          </ul>
        </Section>
      ) : null}

      <ClosingCta body="Launch a self-serve campaign in a few minutes, or apply for a managed one." />
    </>
  );
}
