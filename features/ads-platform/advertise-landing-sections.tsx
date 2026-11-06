import { ArrowRight, Globe2, MapPin, Megaphone, Users } from "lucide-react";

import { NEU_RAISED } from "@/components/landing/landing-classes";
import { TapOnceLink } from "@/features/ui/tap-once-link";
import { compactCount, usdc, type PriceSheet, type PublicAudience } from "@/lib/ads-platform/public-offer";
import type { CaseStudy } from "@/lib/ads-platform/public-page";

/**
 * The server-rendered parts of /advertise (owner, 2026-11-06). They are generated with the page (daily, and when an admin
 * saves), so a visitor gets them in the HTML with no request of their own. Each one renders nothing when it has nothing
 * real to say: no price, no too-small number, no empty case-study shelf.
 */

const H2 = "font-brand text-[1.35rem] font-bold tracking-[-0.03em]";

const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** Daily price by slot, and what the example lengths really cost. USD only. */
export function PriceTable({ sheet }: { sheet: PriceSheet }) {
  if (!sheet.rows.length) return null;
  return (
    <section className="mt-12" aria-labelledby="prices">
      <h2 id="prices" className={H2}>
        Prices
      </h2>
      <p className="mt-1.5 text-[14px] text-muted-foreground">
        You buy days on a slot. Per day is the lowest any package of that slot works out at. Prices are in US dollars, and the exact total is confirmed before you pay.
      </p>
      <div className={`mt-4 overflow-x-auto rounded-[22px] ${NEU_RAISED}`}>
        <table className="w-full min-w-[22rem] text-left text-[13.5px]">
          <thead>
            <tr className="text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
              <th scope="col" className="px-4 pb-2 pt-3.5 font-semibold">Slot</th>
              <th scope="col" className="px-2 pb-2 pt-3.5 text-right font-semibold">Per day</th>
              {sheet.days.map((d) => (
                <th key={d} scope="col" className="px-2 pb-2 pt-3.5 text-right font-semibold last:pr-4">
                  {d} days
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {sheet.rows.map((r) => (
              <tr key={r.code} className="border-t border-frenz-line">
                <th scope="row" className="px-4 py-2.5 font-semibold">{r.name}</th>
                <td className="px-2 py-2.5 text-right">from {usdc(r.fromPerDayCents)}</td>
                {sheet.days.map((d) => {
                  const b = r.budgets.find((x) => x.days === d);
                  return (
                    <td key={d} className="px-2 py-2.5 text-right last:pr-4">
                      {b?.totalCents != null ? usdc(b.totalCents) : <span className="text-muted-foreground">—</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[12px] text-muted-foreground">A dash means that length isn&apos;t sold for that slot. Live promotions are applied when you build your campaign.</p>
    </section>
  );
}

/** Real, measured audience. A figure too small to show well is left out, and with none at all the section is not there. */
export function AudienceStats({ audience: a }: { audience: PublicAudience }) {
  const stats = [
    a.activeVisitors !== null ? { label: "Visitors in the last 30 days", value: compactCount(a.activeVisitors) } : null,
    a.dailyViews !== null ? { label: "Page views a day", value: compactCount(a.dailyViews) } : null,
    a.monthlyViews !== null ? { label: "Page views in the last 30 days", value: compactCount(a.monthlyViews) } : null,
  ].filter((x): x is { label: string; value: string } => x !== null);
  const places = a.topCities.length ? a.topCities.map((c) => ({ key: `${c.country}-${c.city}`, name: `${c.city}, ${countryName(c.country)}`, share: c.share })) : a.topCountries.map((c) => ({ key: c.code, name: countryName(c.code), share: c.share }));
  if (!stats.length && !places.length) return null;
  return (
    <section className="mt-12" aria-labelledby="audience">
      <h2 id="audience" className={H2}>
        Who you&apos;ll reach
      </h2>
      <p className="mt-1.5 text-[14px] text-muted-foreground">Measured on Frenzsave and refreshed daily. Bots are left out.</p>
      {stats.length ? (
        <dl className="mt-4 grid gap-3 sm:grid-cols-3">
          {stats.map((s) => (
            <div key={s.label} className={`rounded-[22px] p-4 ${NEU_RAISED}`}>
              <dt className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground">
                <Users className="h-3.5 w-3.5" aria-hidden /> {s.label}
              </dt>
              <dd className="mt-1 text-[1.6rem] font-bold tabular-nums tracking-[-0.03em]">{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {places.length ? (
        <div className={`mt-3 rounded-[22px] p-4 ${NEU_RAISED}`}>
          <p className="flex items-center gap-1.5 text-[13px] font-semibold">
            {a.topCities.length ? <MapPin className="h-4 w-4 text-indigo-600" aria-hidden /> : <Globe2 className="h-4 w-4 text-indigo-600" aria-hidden />}
            {a.topCities.length ? "Top cities" : "Top countries"}
          </p>
          <ol className="mt-2 space-y-1.5">
            {places.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-3 text-[13.5px]">
                <span className="min-w-0 truncate">{p.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{p.share.toLocaleString("en-US")}% of views</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

/** Admin-managed. Hidden until at least one is published. */
export function CaseStudies({ items }: { items: CaseStudy[] }) {
  if (!items.length) return null;
  return (
    <section className="mt-12" aria-labelledby="stories">
      <h2 id="stories" className={H2}>
        Businesses advertising on Frenzsave
      </h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {items.map((c) => (
          <li key={c.id} className={`overflow-hidden rounded-[22px] ${NEU_RAISED}`}>
            {c.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- an admin's https link, any host
              <img src={c.imageUrl} alt="" loading="lazy" decoding="async" className="aspect-[1.9] w-full object-cover" />
            ) : null}
            <div className="p-4">
              <p className="text-[12.5px] font-semibold text-muted-foreground">{c.businessName}</p>
              <p className="mt-1 text-[15px] font-semibold leading-snug">{c.headline}</p>
              {c.resultLabel ? <p className="mt-2 inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-[12px] font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">{c.resultLabel}</p> : null}
              <p className="mt-2 whitespace-pre-line text-[13.5px] leading-relaxed text-muted-foreground">{c.body}</p>
              {c.linkUrl ? (
                <a href={c.linkUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1 text-[13.5px] font-semibold text-indigo-700 dark:text-indigo-300">
                  Visit {c.businessName} <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </a>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For creators: the referral programme, at the live rate. Not shown while the programme is off. */
export function CreatorReferralBand({ percent, windowDays }: { percent: number | null; windowDays: number }) {
  if (percent === null || percent <= 0) return null;
  return (
    <section className={`mt-12 rounded-[22px] p-5 ${NEU_RAISED}`} aria-labelledby="creators">
      <h2 id="creators" className="flex items-center gap-2 text-[16px] font-semibold">
        <Megaphone className="h-4 w-4 text-indigo-600" aria-hidden /> Creator? Earn when businesses you bring advertise
      </h2>
      <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
        Share your link from the Creator Lounge. For {windowDays} days you earn {percent.toLocaleString("en-US")}% of what a business you referred pays for ads, into your Exclusive balance. Free trial credit doesn&apos;t count.
      </p>
      <TapOnceLink href="/account/creator-lounge" prefetch={false} className="mt-2 inline-flex min-h-[2.75rem] items-center gap-1 text-[13.5px] font-semibold text-indigo-700 dark:text-indigo-300">
        Get your link <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </TapOnceLink>
    </section>
  );
}
