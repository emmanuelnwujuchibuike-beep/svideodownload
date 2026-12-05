import { AudienceStrip, Faq, faqLd, type FaqItem } from "@/features/ads-site/blocks";
import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/ads-site/chrome";
import { getAdsSiteData, longDate } from "@/lib/ads-site/data";
import { adsPageMetadata, pageGraph } from "@/lib/ads-site/seo";

export const revalidate = 3600;

const TITLE = "Audience — who you reach on Frenzsave";
const DESCRIPTION =
  "Frenzsave's measured audience for advertisers: monthly visitors, daily page views, top countries and cities, and the share of traffic each ad placement reaches. Real analytics, never estimates.";

export const metadata = adsPageMetadata({ path: "/audience", title: TITLE, description: DESCRIPTION });

const FAQ: FaqItem[] = [
  { q: "Where do these numbers come from?", a: "From Frenzsave's own first-party analytics: page views recorded on frenzsave.com. They are recalculated every day and are not estimates or third-party panel data." },
  { q: "Why are some figures missing?", a: "A figure is published only once there is enough data for it to mean something. Below that, it is left out rather than rounded up." },
  { q: "How is location measured?", a: "From the visitor's network location at country and city level. No precise location is collected, and visitors whose location can't be told are not counted in the shares." },
  { q: "Will I see my own campaign's audience?", a: "Yes. Your campaign dashboard reports views, clicks, click-through rate and spend, by placement and by day." },
];

const regionName = (() => {
  try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return (code: string) => names.of(code) ?? code;
  } catch {
    return (code: string) => code;
  }
})();

function ShareList({ title, rows }: { title: string; rows: { name: string; share: number }[] }) {
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.share));
  return (
    <div className="rounded-[22px] border border-frenz-line p-6">
      <h3 className="text-[16px] font-semibold">{title}</h3>
      <ul className="mt-4 space-y-3">
        {rows.map((r) => (
          <li key={r.name}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span>{r.name}</span>
              <span className="font-semibold tabular-nums">{r.share.toLocaleString("en-US", { maximumFractionDigits: 1 })}%</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-frenz-fill" aria-hidden>
              <div className="h-full rounded-full bg-frenz-violet" style={{ width: `${Math.max(2, (r.share / max) * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function AudiencePage() {
  const data = await getAdsSiteData();
  const a = data.audience;
  const countries = a.topCountries.map((c) => ({ name: regionName(c.code), share: c.share }));
  const cities = a.topCities.map((c) => ({ name: `${c.city}, ${regionName(c.country)}`, share: c.share }));
  const reach = data.placements.filter((p) => p.reachPercent !== null).sort((x, y) => (y.reachPercent ?? 0) - (x.reachPercent ?? 0));
  const measured = longDate(data.audienceMeasuredAt);
  return (
    <>
      <JsonLd data={pageGraph({ path: "/audience", title: TITLE, description: DESCRIPTION, extra: [faqLd(FAQ)] })} />
      <PageIntro
        label="Audience"
        eyebrow="Audience"
        title="Who sees your ad"
        lead={
          <p>
            Frenzsave is used to save videos, create with AI and keep up with friends. These are the measured figures for the last 30 days{measured ? `, updated ${measured}` : ""}. Nothing on this page is an estimate.
          </p>
        }
      />

      <AudienceStrip data={data} className="mt-8" />

      {countries.length || cities.length ? (
        <Section id="locations" title="Where the audience is" lead="Share of located page views over the last 30 days. Places with too little traffic to name are left out.">
          <div className="grid gap-4 md:grid-cols-2">
            <ShareList title="Top countries" rows={countries} />
            <ShareList title="Top cities" rows={cities} />
          </div>
          {a.countries.length > countries.length ? (
            <p className="mt-3 text-[13px] text-muted-foreground">Visitors came from {a.countries.length} countries with regular traffic. You can target any of them when you set up a campaign.</p>
          ) : null}
        </Section>
      ) : null}

      {reach.length ? (
        <Section id="reach" title="Reach by placement" lead={`The share of all page views over the last ${data.reachWindowDays} days that were on pages where each placement appears.`}>
          <ShareList title="Placements" rows={reach.map((p) => ({ name: p.name, share: p.reachPercent! }))} />
        </Section>
      ) : null}

      <Section id="what-they-do" title="What people do on Frenzsave">
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[
            ["Save videos", "Paste a link from TikTok, Instagram, Facebook, X and more, and keep the video in original quality."],
            ["Create with AI", "Turn images into video, generate pictures and voices, and save the results."],
            ["Scroll and share", "Follow friends and creators in the Feed, Reels and Stories."],
            ["Come back to their library", "Watch past downloads again in History, on any device."],
          ].map(([t, b]) => (
            <li key={t} className="rounded-[22px] border border-frenz-line p-6">
              <p className="text-[16px] font-semibold">{t}</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{b}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="faq" title="About these figures">
        <Faq items={FAQ} />
      </Section>

      <ClosingCta body="Choose the countries and cities that matter to you when you set up the campaign — you only pay for views there." />
    </>
  );
}
