import Link from "@/features/subsite/link";

import { Faq, OfferCards, faqLd, offerScope, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { getAdsSiteData, usd } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";
import { ADS_SITE_URL } from "@/lib/ads-site/site";


const TITLE = "Advertising offers — discounts, free days and first-campaign credit";
const DESCRIPTION =
  "Current Frenzsave Ads offers: live discounts and free campaign days, the first-campaign credit for new advertisers, and volume discounts on views. Applied automatically at checkout.";

export const metadata = adsPageMetadata({ path: "/offers", title: TITLE, description: DESCRIPTION });

const FAQ: FaqItem[] = [
  { q: "Do I need a promo code?", a: "No. Every offer on this page is applied automatically when your campaign qualifies, and the discounted price is shown before you pay." },
  { q: "Can I combine offers?", a: "No. When more than one offer applies, the largest discount is used." },
  { q: "Who can use the first-campaign credit?", a: "A new advertiser with a verified email who has never paid for an ad on Frenzsave. It is once per account and per email or phone number, on a campaign bought by days." },
];

export default async function OffersPage() {
  const data = await getAdsSiteData();
  const anything = data.offers.length > 0 || data.trialCreditCents > 0 || (data.views?.discounts.length ?? 0) > 0;
  return (
    <>
      <JsonLd
        data={pageGraph({
          path: "/offers",
          title: TITLE,
          description: DESCRIPTION,
          extra: [
            faqLd(FAQ),
            ...data.offers.map((o) => ({
              "@type": "Offer",
              name: o.name,
              description: `${o.discountPercent > 0 ? `${o.discountPercent}% off` : ""}${o.discountPercent > 0 && o.extraDays > 0 ? " and " : ""}${o.extraDays > 0 ? `${o.extraDays} free days` : ""} on ${offerScope(o)}.`,
              url: `${ADS_SITE_URL}/offers`,
              ...(o.endsAt ? { validThrough: o.endsAt } : {}),
              seller: { "@id": "https://www.frenzsave.com/#organization" },
            })),
          ],
        })}
      />
      <PageIntro
        page="/offers"
        label="Offers"
        eyebrow="Offers"
        title="Offers running now"
        lead={<p>Discounts and free days set by the Frenzsave Ads team, applied automatically at checkout. This page always shows what is live today.</p>}
      />

      {anything ? (
        <div className="mt-8">
          <OfferCards offers={data.offers} trialCreditCents={data.trialCreditCents} />
        </div>
      ) : (
        <p className="mt-10 rounded-[22px] border border-frenz-line p-6 text-[15px]">
          There is no offer running today. <Link href="/pricing" className="font-semibold text-frenz-violet">See the current prices</Link>.
        </p>
      )}

      {data.views?.discounts.length ? (
        <Section id="volume" title="Volume discounts on views" lead="For CPM campaigns, the more views you buy, the lower the price per view.">
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
            {data.views.discounts.map((d) => (
              <li key={d.minViews} className="rounded-[22px] border border-frenz-line p-5">
                <p className="font-brand text-[1.6rem] font-bold tracking-[-0.03em]">{d.percent}%</p>
                <p className="mt-1 text-[13.5px] text-muted-foreground">from {d.minViews.toLocaleString("en-US")} views</p>
              </li>
            ))}
          </ul>
          {data.fromCpmMinor !== null ? <p className="mt-3 text-[13px] text-muted-foreground">Off the views price, which starts at {usd(data.fromCpmMinor)} per 1,000 views.</p> : null}
        </Section>
      ) : null}

      <Section id="faq" title="Offer questions">
        <Faq items={FAQ} />
      </Section>

      <ClosingCta body="Offers end on the date shown. Book while one is running and the discounted price is fixed for your whole campaign." />
    </>
  );
}
