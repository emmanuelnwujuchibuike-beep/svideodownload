import { BadgePercent, CalendarPlus, ChevronDown, Clock, Gift, MapPin } from "lucide-react";
import Link from "@/features/subsite/link";

import { compactCount } from "@/lib/ads-platform/public-offer";
import { longDate, usd, type AdsSiteData, type OfferInfo, type PlacementInfo } from "@/lib/ads-site/data";
import { cn } from "@/lib/utils";

/*
  The ad site's content blocks. Server components only: every price, placement and figure is in the HTML a crawler
  reads. Each block renders NOTHING when it has nothing real to show — a measured number or no number.
*/

const CARD = "rounded-[22px] border border-frenz-line bg-background";

/** The measured audience in one strip. Each figure appears only above its publishing floor (public-offer.ts). */
export function AudienceStrip({ data, className }: { data: AdsSiteData; className?: string }) {
  const a = data.audience;
  const stats = [
    a.activeVisitors !== null ? { value: compactCount(a.activeVisitors), label: "people visited in the last 30 days" } : null,
    a.monthlyViews !== null ? { value: compactCount(a.monthlyViews), label: "page views in the last 30 days" } : null,
    a.dailyViews !== null ? { value: compactCount(a.dailyViews), label: "page views on a typical day" } : null,
    a.located && a.countries.length > 0 ? { value: String(a.countries.length), label: "countries with regular visitors" } : null,
  ].filter((s): s is { value: string; label: string } => s !== null);
  if (!stats.length) return null;
  const when = longDate(data.audienceMeasuredAt);
  return (
    <div className={className}>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[22px] border border-frenz-line bg-frenz-line md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="bg-background p-5">
            <dt className="text-[13px] leading-snug text-muted-foreground">{s.label}</dt>
            <dd className="order-first font-brand text-[2rem] font-bold tracking-[-0.03em] tabular-nums">{s.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 text-[12.5px] text-muted-foreground">Measured by Frenzsave&apos;s own analytics{when ? `, updated ${when}` : ""}. Not an estimate, and not a third-party claim.</p>
    </div>
  );
}

function PriceCell({ list, price, percent }: { list: number; price: number; percent: number }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-semibold tabular-nums">{usd(price)}</span>
      {percent > 0 ? (
        <s className="text-[12.5px] text-muted-foreground tabular-nums" aria-label={`was ${usd(list)}`}>
          {usd(list)}
        </s>
      ) : null}
    </span>
  );
}

/** Every placement × every package length, with the live promotion applied and the list price struck through. */
export function PackageTable({ placements }: { placements: readonly PlacementInfo[] }) {
  const sold = placements.filter((p) => p.packages.length > 0);
  if (!sold.length) return null;
  const lengths = [...new Set(sold.flatMap((p) => p.packages.map((k) => k.days)))].sort((a, b) => a - b);
  return (
    <div className={cn(CARD, "overflow-x-auto")}>
      <table className="w-full min-w-[640px] border-collapse text-left text-[14px]">
        <caption className="sr-only">Fixed campaign prices by placement and length, in US dollars</caption>
        <thead>
          <tr className="border-b border-frenz-line text-[12.5px] uppercase tracking-[0.06em] text-muted-foreground">
            <th scope="col" className="px-5 py-3.5 font-semibold">
              Placement
            </th>
            {lengths.map((d) => (
              <th key={d} scope="col" className="px-4 py-3.5 font-semibold">
                {d} {d === 1 ? "day" : "days"}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sold.map((p) => (
            <tr key={p.code} className="border-b border-frenz-line last:border-0">
              <th scope="row" className="px-5 py-4 align-top font-semibold">
                <Link href={`/ad-placements#${p.code}`} className="hover:text-frenz-violet">
                  {p.name}
                </Link>
                {p.format.name.toLowerCase() !== p.name.toLowerCase() ? <span className="mt-0.5 block text-[12.5px] font-normal text-muted-foreground">{p.format.name}</span> : null}
              </th>
              {lengths.map((d) => {
                const k = p.packages.find((x) => x.days === d);
                return (
                  <td key={d} className="px-4 py-4 align-top">
                    {k ? (
                      <>
                        <PriceCell list={k.list} price={k.price} percent={k.discountPercent} />
                        {k.extraDays > 0 ? <span className="mt-0.5 block text-[12px] font-medium text-emerald-700 dark:text-emerald-300">+{k.extraDays} free days</span> : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground" aria-label="not sold">
                        —
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** CPM: the rate per 1,000 views for every placement sold by views, and the volume discounts. */
export function CpmTable({ data }: { data: AdsSiteData }) {
  const rows = data.placements.filter((p) => p.cpmMinor !== null);
  if (!rows.length || !data.views) return null;
  const v = data.views;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className={cn(CARD, "overflow-x-auto")}>
        <table className="w-full min-w-[420px] border-collapse text-left text-[14px]">
          <caption className="sr-only">Prices per 1,000 views (CPM), in US dollars</caption>
          <thead>
            <tr className="border-b border-frenz-line text-[12.5px] uppercase tracking-[0.06em] text-muted-foreground">
              <th scope="col" className="px-5 py-3.5 font-semibold">
                Placement
              </th>
              <th scope="col" className="px-4 py-3.5 font-semibold">
                CPM
              </th>
              <th scope="col" className="px-4 py-3.5 font-semibold">
                Smallest campaign
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.code} className="border-b border-frenz-line last:border-0">
                <th scope="row" className="px-5 py-4 font-semibold">
                  {p.name}
                </th>
                <td className="px-4 py-4 tabular-nums">
                  <span className="font-semibold">{usd(p.cpmMinor!)}</span> <span className="text-muted-foreground">/ 1,000 views</span>
                </td>
                <td className="px-4 py-4 tabular-nums text-muted-foreground">
                  {v.minViews.toLocaleString("en-US")} views · {usd(Math.floor((v.minViews * p.cpmMinor!) / 1000))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {v.discounts.length ? (
        <div className={cn(CARD, "p-5")}>
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            <BadgePercent className="h-4 w-4 text-frenz-violet" aria-hidden /> Volume discounts on views
          </p>
          <ul className="mt-3 divide-y divide-frenz-line text-[14px]">
            {v.discounts.map((d) => (
              <li key={d.minViews} className="flex items-center justify-between py-2.5 tabular-nums">
                <span>From {compactCount(d.minViews)} views</span>
                <span className="font-semibold">{d.percent}% off</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12.5px] leading-snug text-muted-foreground">
            The largest discount your target reaches applies. Buy from {compactCount(v.minViews)} to {compactCount(v.maxViews)} views, in steps of {v.step.toLocaleString("en-US")}.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** One placement, explained: where, what format, how it is billed, what the creative must be. */
export function PlacementCard({ p }: { p: PlacementInfo }) {
  const cheapest = p.packages.length ? p.packages.reduce((a, b) => (b.price < a.price ? b : a)) : null;
  return (
    <article id={p.code} className={cn(CARD, "scroll-mt-24 p-6")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-brand text-[1.3rem] font-bold tracking-[-0.02em]">{p.name}</h3>
          {p.format.name.toLowerCase() !== p.name.toLowerCase() ? <p className="mt-0.5 text-[13.5px] font-medium text-frenz-violet">{p.format.name}</p> : null}
        </div>
        {p.reachPercent !== null ? (
          <p className="rounded-full bg-frenz-fill px-3 py-1 text-[12.5px] font-semibold tabular-nums">Reaches {p.reachPercent}% of page views</p>
        ) : null}
      </div>
      {p.description ? <p className="mt-3 text-[14.5px] leading-relaxed text-foreground/80">{p.description}</p> : null}
      <dl className="mt-5 grid gap-4 text-[14px] sm:grid-cols-3">
        <div>
          <dt className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" aria-hidden /> Location
          </dt>
          <dd className="mt-1">{p.where.join(", ")}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <Clock className="h-3.5 w-3.5" aria-hidden /> Billing
          </dt>
          <dd className="mt-1">
            {[p.packages.length ? `Fixed price, ${p.packages[0]!.days === p.packages[p.packages.length - 1]!.days ? p.packages[0]!.days : `${p.packages[0]!.days}–${p.packages[p.packages.length - 1]!.days}`} days` : null, p.cpmMinor !== null ? `CPM, ${usd(p.cpmMinor)} per 1,000 views` : null]
              .filter(Boolean)
              .join(" · ")}
          </dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            <BadgePercent className="h-3.5 w-3.5" aria-hidden /> From
          </dt>
          <dd className="mt-1">{cheapest ? <PriceCell list={cheapest.list} price={cheapest.price} percent={cheapest.discountPercent} /> : p.cpmMinor !== null ? `${usd(p.cpmMinor)} CPM` : "—"}</dd>
        </div>
      </dl>
      <div className="mt-5 border-t border-frenz-line pt-4">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Creative requirements</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {p.format.specs.map((s) => (
            <li key={s} className="rounded-full border border-frenz-line px-3 py-1 text-[13px]">
              {s}
            </li>
          ))}
          {p.format.recommended ? <li className="rounded-full border border-frenz-line px-3 py-1 text-[13px]">Recommended: {p.format.recommended}</li> : null}
        </ul>
      </div>
    </article>
  );
}

/** "every placement", "All slots", "All slots (30 days)" — what an offer applies to. */
export function offerScope(o: OfferInfo): string {
  const where = o.placementName ?? "every placement";
  return o.durationName ? `${where} (${o.durationName})` : where;
}

export function OfferCards({ offers, trialCreditCents }: { offers: readonly OfferInfo[]; trialCreditCents: number }) {
  if (!offers.length && trialCreditCents <= 0) return null;
  return (
    <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {trialCreditCents > 0 ? (
        <li className={cn(CARD, "p-6")}>
          <Gift className="h-5 w-5 text-emerald-600" aria-hidden />
          <p className="mt-3 font-brand text-[1.6rem] font-bold tracking-[-0.03em]">{usd(trialCreditCents)} off</p>
          <p className="mt-1 text-[15px] font-semibold">Your first campaign</p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
            For a new advertiser with a verified email who has never paid for an ad on Frenzsave. Once per account, on a campaign bought by days.
          </p>
        </li>
      ) : null}
      {offers.map((o) => {
        const ends = longDate(o.endsAt);
        return (
          <li key={o.id} className={cn(CARD, "p-6")}>
            {o.discountPercent > 0 ? <BadgePercent className="h-5 w-5 text-frenz-violet" aria-hidden /> : <CalendarPlus className="h-5 w-5 text-frenz-violet" aria-hidden />}
            <p className="mt-3 font-brand text-[1.6rem] font-bold tracking-[-0.03em]">
              {[o.discountPercent > 0 ? `${o.discountPercent}% off` : null, o.extraDays > 0 ? `+${o.extraDays} free days` : null].filter(Boolean).join(" + ")}
            </p>
            <p className="mt-1 text-[15px] font-semibold">{o.name}</p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted-foreground">
              On {offerScope(o)}. {ends ? `Ends ${ends}.` : "Running now, until further notice."} Applied automatically at checkout.
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export interface FaqItem {
  q: string;
  a: string;
}

export function Faq({ items }: { items: readonly FaqItem[] }) {
  return (
    <div className={cn(CARD, "divide-y divide-frenz-line")}>
      {items.map(({ q, a }) => (
        <details key={q} className="group px-5 py-1">
          <summary className="flex min-h-[3.25rem] cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
            {q}
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="pb-4 text-[14.5px] leading-relaxed text-muted-foreground">{a}</p>
        </details>
      ))}
    </div>
  );
}

export const faqLd = (items: readonly FaqItem[]) => ({
  "@type": "FAQPage",
  mainEntity: items.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});

export function Steps({ steps }: { steps: readonly { title: string; body: string }[] }) {
  return (
    <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s.title} className={cn(CARD, "p-6")}>
          <span className="font-brand text-[13px] font-bold tabular-nums text-frenz-violet">{String(i + 1).padStart(2, "0")}</span>
          <p className="mt-2 text-[16px] font-semibold">{s.title}</p>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{s.body}</p>
        </li>
      ))}
    </ol>
  );
}

/** Pricing as schema.org offers: one Service with an AggregateOffer per placement — real prices only. */
export function servicesLd(data: AdsSiteData) {
  return data.placements.map((p) => {
    const prices = [...p.packages.map((k) => k.price), ...(p.cpmMinor !== null && data.views ? [Math.floor((data.views.minViews * p.cpmMinor) / 1000)] : [])];
    return {
      "@type": "Service",
      name: `${p.name} advertising on Frenzsave`,
      serviceType: "Online advertising",
      description: p.description ?? `${p.format.name} on Frenzsave.`,
      provider: { "@id": "https://frenzsave.com/#organization" },
      areaServed: "Worldwide",
      offers: { "@type": "AggregateOffer", priceCurrency: "USD", lowPrice: (Math.min(...prices) / 100).toFixed(2), highPrice: (Math.max(...prices) / 100).toFixed(2), offerCount: prices.length },
    };
  });
}
