import Link from "@/features/subsite/link";

import { CpmTable, Faq, PackageTable, faqLd, servicesLd, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { MAX_TARGETS } from "@/lib/ads-platform/targeting";
import { getAdsSiteData, longDate, usd } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";


const TITLE = "Advertising prices — fixed campaigns and CPM";
const DESCRIPTION =
  "Frenzsave Ads pricing in US dollars: fixed prices per placement for 2 to 30 days, CPM per 1,000 views with volume discounts, live offers, a first-campaign credit and regional ad selection by country and city. No hidden fees.";

export const metadata = adsPageMetadata({ path: "/pricing", title: TITLE, description: DESCRIPTION });

const FAQ: FaqItem[] = [
  { q: "Are there any fees on top of the price?", a: "No. The total shown before checkout is what you are charged. Your payment provider or bank may convert it to your local currency." },
  { q: "Do price changes affect a campaign I have already bought?", a: "No. The price is fixed for your campaign once it is paid. A later change only applies to new campaigns and extensions." },
  { q: "What is the difference between fixed pricing and CPM?", a: "A fixed campaign runs for a set number of days at one price, however many views it gets. A CPM campaign buys a number of views at a price per 1,000, and runs until they are delivered." },
  { q: "What happens if a CPM campaign doesn't reach its views in time?", a: "When automatic extension is on, the campaign is extended at no extra cost until the views are delivered, up to a set number of extensions." },
  { q: "Do offers add together?", a: "No. When more than one offer applies to a campaign, the largest discount is used." },
  { q: "Can I show my ad only in my country or city?", a: `Yes. Frenzsave offers regional ad selection: when you create a campaign, keep All countries or choose up to ${MAX_TARGETS} countries and cities. Only people in those places see your ad, at the same price.` },
  { q: "Can I extend a live campaign?", a: "Yes. You pay only for the extra days at the price shown, and the end date moves once the payment is confirmed." },
];

export default async function PricingPage() {
  const data = await getAdsSiteData();
  const read = longDate(data.pricesAt);
  return (
    <>
      <JsonLd data={pageGraph({ path: "/pricing", title: TITLE, description: DESCRIPTION, extra: [...servicesLd(data), faqLd(FAQ)] })} />
      <PageIntro
        page="/pricing"
        label="Pricing"
        eyebrow="Pricing"
        title="Simple prices, in US dollars"
        lead={
          <p>
            Pay a fixed price for a number of days{data.fromCpmMinor !== null ? ", or buy views at a price per 1,000 (CPM)" : ""}. Live offers are already applied below, with the list price struck through. You see the exact
            total before you pay.
          </p>
        }
      >
        {data.fromPackageMinor !== null || data.fromCpmMinor !== null ? (
          <dl className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
            {data.fromPackageMinor !== null ? (
              <div>
                <dt className="text-[13px] text-muted-foreground">Fixed campaigns from</dt>
                <dd className="font-brand text-[2rem] font-bold tracking-[-0.03em] tabular-nums">{usd(data.fromPackageMinor)}</dd>
              </div>
            ) : null}
            {data.fromCpmMinor !== null ? (
              <div>
                <dt className="text-[13px] text-muted-foreground">CPM from</dt>
                <dd className="font-brand text-[2rem] font-bold tracking-[-0.03em] tabular-nums">{usd(data.fromCpmMinor)}</dd>
              </div>
            ) : null}
            {data.trialCreditCents > 0 ? (
              <div>
                <dt className="text-[13px] text-muted-foreground">Off your first campaign</dt>
                <dd className="font-brand text-[2rem] font-bold tracking-[-0.03em] tabular-nums text-emerald-700 dark:text-emerald-300">{usd(data.trialCreditCents)}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </PageIntro>

      {!data.open ? (
        <p className="mt-10 rounded-[22px] border border-frenz-line p-6 text-[15px]">
          New bookings are paused right now. <Link href="/contact" className="font-semibold text-frenz-violet">Contact the team</Link> and we will let you know when they reopen.
        </p>
      ) : null}

      {/* owner, 2026-12-10: "make a clear ad description in the pricing page that shows that frenzsave offers regional ad selections" */}
      <Section id="regions" title="Regional ad selection" lead="Frenzsave lets you choose where your ad is seen. Show it to everyone, or only to people in the countries and cities you pick.">
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["Every country, or only yours", `All countries is the default. Choose one country or several — up to ${MAX_TARGETS} places in one campaign.`],
            ["Down to the city", "Narrow a country to a single city where we have city traffic, so a local business reaches its own customers."],
            ["No extra fee", "Choosing regions costs nothing extra. The prices on this page are the same with or without it."],
            ["Views only where you chose", "Someone whose location can't be confirmed never sees a regional ad, so you never pay for a view outside your places."],
          ].map(([t, b]) => (
            <li key={t} className="rounded-[22px] border border-frenz-line p-6">
              <p className="text-[16px] font-semibold">{t}</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{b}</p>
            </li>
          ))}
        </ul>
      </Section>

      {data.placements.some((p) => p.packages.length) ? (
        <Section id="fixed" title="Fixed-price campaigns" lead="One price per placement and length. Your ad runs for the whole period, rotating with the other ads booked in the same place.">
          <PackageTable placements={data.placements} />
          {read ? <p className="mt-3 text-[12.5px] text-muted-foreground">Prices as of {read}. Updated automatically when they change.</p> : null}
        </Section>
      ) : null}

      {data.views ? (
        <Section id="cpm" title="CPM — pay per 1,000 views" lead="Choose how many views you want. A view counts once, when at least half of your ad stays on screen for a full second.">
          <CpmTable data={data} />
          {data.views.autoExtend ? (
            <p className="mt-3 text-[13px] text-muted-foreground">
              If the views are not delivered in the period you chose, the campaign is extended by {data.views.extensionDays} days at no extra cost.
            </p>
          ) : null}
        </Section>
      ) : null}

      <Section id="what-sets-the-price" title="What sets the price">
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["The placement", "Where your ad shows — a single place, or every slot at once with All slots."],
            ["The length or the views", "How many days a fixed campaign runs, or how many views a CPM campaign buys."],
            ["Live offers", "Discounts and free days, applied automatically. The largest one that applies is used."],
            ["Volume", "Larger CPM campaigns earn a bigger discount on the views price."],
          ].map(([t, b]) => (
            <li key={t} className="rounded-[22px] border border-frenz-line p-6">
              <p className="text-[16px] font-semibold">{t}</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{b}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="faq" title="Pricing questions">
        <Faq items={FAQ} />
      </Section>

      <ClosingCta title="Have a bigger budget?" body="Brands and agencies can apply for a managed campaign across several placements and markets. Tell us your budget and dates and we reply with a plan." />
    </>
  );
}
