import { ArrowRight, AudioLines, Clapperboard, Film, ImagePlay, Mic, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, OPEN_AI, Section } from "@/features/ai-site/chrome";
import { GuideBlocks, GuideFaq, aiPathOf, aiTitleOf, faqLd } from "@/features/ai-site/guide";
import { getAiSiteData, money } from "@/lib/ai-site/data";
import { aiPageGraph, aiPageMetadata } from "@/lib/ai-site/seo";
import { guideByPath, guidesIn } from "@/lib/seo/guides";

/** Static, refreshed hourly for the live "from" prices; the words come from lib/seo/guides.ts. */
export const revalidate = 3600;

const hub = guideByPath("/frenz-ai")!;

export const metadata = aiPageMetadata({ path: "/", title: aiTitleOf(hub), description: hub.description, absoluteTitle: true });

/** A real icon per tool (owner's first rule: never an emoji). */
const ICONS: Record<string, LucideIcon> = {
  "/text-to-video": Film,
  "/image-to-video": ImagePlay,
  "/lip-sync": AudioLines,
  "/text-to-speech": Mic,
  "/voice-cloning": Mic,
  "/kling-ai": Clapperboard,
};

export default async function AiHome() {
  const data = await getAiSiteData();
  const guides = guidesIn("frenz-ai");
  const tools = guides.filter((g) => !g.article);
  const tutorials = guides.filter((g) => g.article);
  const plans = data?.plans.enabled ? data.plans.plans : [];
  const fromPlan = plans.length ? Math.min(...plans.map((p) => p.priceCents)) : null;
  const fromPack = data?.packs.length ? Math.min(...data.packs.map((k) => k.priceMinor)) : null;

  return (
    <>
      <JsonLd data={aiPageGraph({ path: "/", title: aiTitleOf(hub), description: hub.description, extra: [faqLd(hub.faqs)] })} />

      <section aria-labelledby="hero" className="pb-6 pt-12 sm:pt-20">
        <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">Frenz AI</p>
        <h1 id="hero" className="mt-4 max-w-4xl font-brand text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[4.25rem]">
          Create videos, voices and lip sync <span className="text-frenz-violet">from an idea.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-[18px] leading-relaxed text-foreground/75">{hub.intro}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href={OPEN_AI.href} className={BUTTON_PRIMARY}>
            {OPEN_AI.label} <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <Link href="/pricing" className={BUTTON_SECONDARY}>
            See pricing
          </Link>
        </div>
        {fromPlan !== null || fromPack !== null ? (
          <p className="mt-5 text-[14px] text-muted-foreground">
            {[fromPack !== null ? `Credit packs from ${money(fromPack, "$")}` : null, fromPlan !== null ? `plans from ${money(fromPlan, data!.plans.symbol)} a month` : null].filter(Boolean).join(" · ")} · the price of every creation shown before you confirm
          </p>
        ) : null}
      </section>

      <Section id="tools" title="The tools" lead="Each one explained in plain words, so you know what to expect before you open it.">
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {tools.map((g) => {
            const path = aiPathOf(g);
            const Icon = ICONS[path] ?? Clapperboard;
            return (
              <li key={g.path}>
                <Link href={path} className="flex h-full flex-col rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
                  <Icon className="h-5 w-5 text-frenz-violet" aria-hidden />
                  <span className="mt-3 font-brand text-[1.2rem] font-bold tracking-[-0.02em]">{g.h1}</span>
                  <span className="mt-2 line-clamp-3 text-[14px] leading-relaxed text-muted-foreground">{g.description}</span>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[14px] font-semibold text-frenz-violet">
                    Read more <ArrowRight className="h-4 w-4" aria-hidden />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      <GuideBlocks g={hub} />

      {tutorials.length ? (
        <Section id="guides" title="Guides">
          <ul className="grid gap-4 md:grid-cols-2">
            {tutorials.map((g) => (
              <li key={g.path}>
                <Link href={aiPathOf(g)} className="flex h-full flex-col rounded-[22px] border border-frenz-line p-6 transition-colors hover:border-foreground/30">
                  <span className="text-[16px] font-semibold">{g.h1}</span>
                  <span className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{g.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section id="faq" title="Questions">
        <GuideFaq items={hub.faqs} />
      </Section>

      <ClosingCta body="Sign in on frenzsave.com, pick a tool, and see the price of your creation before anything is made." />
    </>
  );
}
