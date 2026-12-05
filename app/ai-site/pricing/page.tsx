import { ArrowRight, Check, Coins, Gift } from "lucide-react";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, PageIntro, Section } from "@/features/ai-site/chrome";
import { GuideFaq, faqLd } from "@/features/ai-site/guide";
import { getAiSiteData, money } from "@/lib/ai-site/data";
import { MAIN_SITE_URL } from "@/lib/ai-site/site";
import { aiPageGraph, aiPageMetadata } from "@/lib/ai-site/seo";

/** Regenerated hourly from the live AI plans (Admin → Frenz AI → Plans), never per visitor. */
export const revalidate = 3600;

const TITLE = "Frenz AI pricing — plans and credits";
const DESCRIPTION =
  "How Frenz AI is priced: one credit balance for every tool, monthly plans with a daily and weekly allowance, and credit packs. The exact price of a creation is shown before you confirm.";

export const metadata = aiPageMetadata({ path: "/pricing", title: TITLE, description: DESCRIPTION });

/** Where plans and credits are bought: the signed-in usage page on frenzsave.com. */
const BUY = `${MAIN_SITE_URL}/ai/usage`;

const FAQ = [
  { q: "How much does one creation cost?", a: "It depends on the tool, the length and the quality you choose. The exact number of credits is shown for your request before you confirm, and nothing is charged until you do." },
  { q: "What happens if a creation fails?", a: "Credits are held while a creation is made and returned if it fails, so you only pay for what you receive." },
  { q: "Do plan credits roll over?", a: "A plan gives a daily and a weekly allowance, each renewing on its own schedule. Credits you buy in packs are added to your balance." },
  { q: "Can I use Frenz AI without a plan?", a: "Yes. Top up credits and pay as you go. A plan is for creating regularly." },
];

const CARD = "rounded-[22px] border border-frenz-line p-6";

/** As many columns as packs on a wide screen (up to five), so the last pack never sits alone on a row. */
const PACK_COLUMNS: Record<number, string> = { 3: "lg:grid-cols-3", 4: "lg:grid-cols-4", 5: "lg:grid-cols-5" };

export default async function AiPricingPage() {
  const data = await getAiSiteData();
  const plans = data?.plans.enabled ? data.plans.plans : [];
  const symbol = data?.plans.symbol ?? "$";
  return (
    <>
      <JsonLd
        data={aiPageGraph({
          path: "/pricing",
          title: TITLE,
          description: DESCRIPTION,
          extra: [
            faqLd(FAQ),
            ...plans.map((p) => ({
              "@type": "Offer",
              name: `Frenz AI ${p.label}`,
              description: p.blurb || `${p.dailyCredits} credits a day, ${p.weeklyCredits} a week.`,
              price: (p.priceCents / 100).toFixed(2),
              priceCurrency: data?.plans.currency ?? "USD",
              url: `https://ai.frenzsave.com/pricing`,
              seller: { "@id": "https://frenzsave.com/#organization" },
            })),
          ],
        })}
      />
      <PageIntro
        label="Pricing"
        eyebrow="Pricing"
        title="One balance for every tool"
        lead={<p>Frenz AI runs on credits shared by every tool. Create with a monthly plan, or top up and pay as you go — you always see the exact price of a creation before you confirm.</p>}
      >
        <div className="mt-8 flex flex-wrap gap-3">
          <a href={BUY} className={BUTTON_PRIMARY}>
            Get credits <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <a href={`${MAIN_SITE_URL}/ai`} className={BUTTON_SECONDARY}>
            Open Frenz AI
          </a>
        </div>
      </PageIntro>

      {plans.length ? (
        <Section id="plans" title="Plans" lead="A daily and a weekly allowance of credits, for creating regularly.">
          <ul className="grid gap-4 md:grid-cols-2">
            {plans.map((p) => (
              <li key={p.id} className={CARD}>
                <p className="text-[15px] font-semibold">{p.label}</p>
                <p className="mt-2 font-brand text-[2.25rem] font-bold tracking-[-0.03em] tabular-nums">
                  {money(p.priceCents, symbol)}
                  <span className="ml-1 text-[15px] font-medium text-muted-foreground">/ {p.interval === "yearly" ? "year" : "month"}</span>
                </p>
                {p.blurb ? <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{p.blurb}</p> : null}
                <ul className="mt-4 space-y-2 text-[14.5px]">
                  {[`${p.dailyCredits.toLocaleString("en-US")} credits every day`, `${p.weeklyCredits.toLocaleString("en-US")} credits every week`, "Every Frenz AI tool"].map((t) => (
                    <li key={t} className="flex items-center gap-2">
                      <Check className="h-4 w-4 shrink-0 text-frenz-violet" aria-hidden /> {t}
                    </li>
                  ))}
                </ul>
                {p.purchasable ? (
                  <a href={BUY} className={`${BUTTON_PRIMARY} mt-6`}>
                    Get {p.label}
                  </a>
                ) : (
                  <p className="mt-6 text-[13.5px] text-muted-foreground">Not available to buy right now.</p>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {data?.packs.length ? (
        <Section id="credits" title="Credit packs" lead="Pay as you go. Credits you buy are added to your balance and work in every tool.">
          <ul className={`grid grid-cols-2 gap-4 md:grid-cols-3 ${PACK_COLUMNS[Math.min(5, Math.max(3, data.packs.length))]}`}>
            {data.packs.map((k) => (
              <li key={k.id} className={`${CARD} ${k.highlight ? "border-frenz-violet/50 bg-frenz-violet/[0.03]" : ""}`}>
                <Coins className="h-5 w-5 text-frenz-violet" aria-hidden />
                <p className="mt-3 font-brand text-[1.6rem] font-bold tracking-[-0.03em] tabular-nums">{k.credits.toLocaleString("en-US")}</p>
                <p className="text-[13.5px] text-muted-foreground">credits{k.bonusCredits > 0 ? ` + ${k.bonusCredits.toLocaleString("en-US")} bonus` : ""}</p>
                <p className="mt-3 text-[16px] font-semibold tabular-nums">{money(k.priceMinor, "$")}</p>
              </li>
            ))}
          </ul>
          {data.custom ? (
            <p className="mt-3 text-[13.5px] text-muted-foreground">
              Or choose your own amount, from {data.custom.minCredits.toLocaleString("en-US")} to {data.custom.maxCredits.toLocaleString("en-US")} credits.
            </p>
          ) : null}
          <a href={BUY} className={`${BUTTON_SECONDARY} mt-6`}>
            Top up credits
          </a>
        </Section>
      ) : null}

      {!data ? (
        <p className="mt-10 rounded-[22px] border border-frenz-line p-6 text-[15px]">
          Current plans and credit prices are shown in Frenz AI. <a href={BUY} className="font-semibold text-frenz-violet">See them on frenzsave.com</a>.
        </p>
      ) : null}

      {data?.freeCreations ? (
        <Section id="free" title="Your first creation">
          <div className={`${CARD} flex gap-4`}>
            <Gift className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
            <p className="text-[15px] leading-relaxed">
              A new account gets {data.freeCreations === 1 ? "one complimentary creation" : `${data.freeCreations} complimentary creations`}, once per device — a short, standard-quality clip to try Frenz AI.
            </p>
          </div>
        </Section>
      ) : null}

      <Section id="how" title="How credits work">
        <ul className="grid gap-4 md:grid-cols-3">
          {[
            ["See the price first", "Every request shows its exact credit cost — the tool, the length and the quality set it — before you confirm."],
            ["Pay only for results", "Credits are held while a creation is made and returned if it fails."],
            ["One balance", "Plan allowances and packs work in every tool: video, lip sync, speech and voices."],
          ].map(([t, b]) => (
            <li key={t} className={CARD}>
              <p className="text-[16px] font-semibold">{t}</p>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{b}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="faq" title="Pricing questions">
        <GuideFaq items={FAQ} />
      </Section>

      <ClosingCta body="Sign in on frenzsave.com, choose a tool and see the price of your creation before anything is made." />
    </>
  );
}
