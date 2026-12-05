import { ClosingCta, JsonLd, PageIntro, Section } from "@/features/exclusive-site/chrome";
import { KeywordHubView, KeywordPageView, type KeywordChrome } from "@/features/subsite/keyword-page";
import { usd } from "@/lib/creator/membership/engine";
import { EXCLUSIVE_KEYWORD_GROUPS, EXCLUSIVE_KEYWORD_PAGES } from "@/lib/exclusive-site/keywords";
import { KEYWORD_HUB } from "@/lib/exclusive-site/keyword-slugs";
import { exclusivePageGraph, exclusivePageMetadata } from "@/lib/exclusive-site/seo";
import { exclusiveUrl } from "@/lib/exclusive-site/site";
import { getLandingSettings } from "@/lib/landing/settings";
import { relatedKeywordPages } from "@/lib/subsites/keyword-pages";

/**
 * exclusive.frenzsave.com's keyword pages and their hub (lib/exclusive-site/keywords.ts). Every fee, period and minimum
 * on these pages is read from the live settings when the page is (re)built — the words never type one.
 */

const chrome: KeywordChrome = { Section, PageIntro, ClosingCta, JsonLd, graph: exclusivePageGraph };
const pathOf = (slug: string) => `/${slug}`;
const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

const STEPS = [
  { title: "Turn on Exclusive", body: "Create a free Frenzsave account and set the price for your subscription." },
  { title: "Post for subscribers", body: "Upload photos and videos only subscribers can open, and choose how blurred the locked preview looks." },
  { title: "Share your link", body: "Put your subscribe link in your bios, stories and chats." },
  { title: "Withdraw", body: "Payments go into your Exclusive balance. Withdraw to your bank, or to PayPal outside Nigeria." },
];

export const findExclusiveKeyword = (slug: string) => EXCLUSIVE_KEYWORD_PAGES.find((p) => p.slug === slug);

export function exclusiveKeywordMetadata(slug: string) {
  const p = findExclusiveKeyword(slug);
  return p ? exclusivePageMetadata({ path: pathOf(p.slug), title: p.title, description: p.description }) : {};
}

async function LiveFees() {
  const sub = (await getLandingSettings()).frenzRewards.sub;
  const rows: [string, string][] = [
    ["Service fee your subscriber pays on top of your price", pct(sub.purchaseFeePercent)],
    ["Access one payment opens", `${sub.periodDays} days`],
    ["Withdrawal fee", `${pct(sub.withdrawalFeePercent)}, plus a flat fee from ${usd(sub.flatFees.underCents)}`],
    ["Minimum withdrawal", usd(sub.minWithdrawalCents)],
    ["When a payment can be withdrawn", sub.holdWorkingHours > 0 ? `${sub.holdWorkingHours} working hours after it is made` : "As soon as it is verified"],
  ];
  return (
    <div>
      <dl className="divide-y divide-frenz-line rounded-[22px] border border-frenz-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap items-baseline justify-between gap-2 px-6 py-4">
            <dt className="text-[14.5px] text-muted-foreground">{k}</dt>
            <dd className="text-[15px] font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13.5px] text-muted-foreground">Read from today&apos;s settings. An illustration of how fees work, not a forecast of earnings.</p>
    </div>
  );
}

export async function ExclusiveKeywordPage({ slug }: { slug: string }) {
  const p = findExclusiveKeyword(slug);
  if (!p) return null;
  return (
    <KeywordPageView
      page={p}
      path={pathOf(p.slug)}
      group={EXCLUSIVE_KEYWORD_GROUPS.find((g) => g.id === p.group)!}
      chrome={chrome}
      steps={STEPS}
      live={await LiveFees()}
      liveTitle="Today's fees and payouts"
      related={relatedKeywordPages(EXCLUSIVE_KEYWORD_PAGES, p)}
      hub={{ href: KEYWORD_HUB, label: "All Exclusive guides" }}
      closing="Turn on Frenz Exclusive for free, set your price and post for your subscribers."
      pathOf={pathOf}
    />
  );
}

const HUB_TITLE = "Frenz Exclusive guides — earn from your content";
const HUB_DESCRIPTION = "Every Frenz Exclusive guide: paid subscriptions for creators, ideas for your kind of content, fees and payouts, growing and protecting your page.";
export const exclusiveHubMetadata = exclusivePageMetadata({ path: KEYWORD_HUB, title: HUB_TITLE, description: HUB_DESCRIPTION });

export function ExclusiveKeywordHub() {
  return (
    <KeywordHubView
      pages={EXCLUSIVE_KEYWORD_PAGES}
      groups={EXCLUSIVE_KEYWORD_GROUPS}
      chrome={chrome}
      path={KEYWORD_HUB}
      title={HUB_TITLE}
      description={HUB_DESCRIPTION}
      h1="Frenz Exclusive guides"
      lead="How paid subscriptions work, what to post, what it costs and how you get paid."
      closing="Turn on Frenz Exclusive for free, set your price and post for your subscribers."
      pathOf={pathOf}
      urlOf={exclusiveUrl}
    />
  );
}
