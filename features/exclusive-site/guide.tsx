import { ArrowRight } from "lucide-react";
import Link from "@/features/subsite/link";
import type { ReactNode } from "react";

import { faqLd, GuideBlocks, GuideFaq } from "@/features/ai-site/guide";
import { exclusiveSiteHref } from "@/lib/exclusive-site/site";
import { exclusivePageGraph } from "@/lib/exclusive-site/seo";
import { guideLabel, type Guide } from "@/lib/seo/guides";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, PageIntro, Section } from "./chrome";

/*
  One earning guide on exclusive.frenzsave.com, from the ONE content source (lib/seo/earn-guides.ts, rendered from the
  live fee settings). Server-rendered, no client code. Links between guides stay on this site; /earn/start and every other
  page leave for frenzsave.com, where the sign-in is (lib/exclusive-site/site.ts exclusiveSiteHref).
*/

const CARD = "rounded-[22px] border border-frenz-line";

/** The guide's title for the browser tab: the old " | Frenzsave" suffix goes, the site template names the brand. */
export const exclusiveTitleOf = (g: Guide) => g.title.replace(/\s*\|\s*Frenzsave$/, "");

/** `/earn/withdraw-to-nigerian-banks` → `/withdraw-to-nigerian-banks`. */
export const exclusivePathOf = (g: Guide) => exclusiveSiteHref(g.path);

function Out({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const to = exclusiveSiteHref(href);
  return /^https?:\/\//.test(to) ? (
    <a href={to} className={className}>
      {children}
    </a>
  ) : (
    <Link href={to} className={className}>
      {children}
    </Link>
  );
}

/** The guides, as cards — the home's "Guides for creators". */
export function GuideCards({ guides }: { guides: readonly Guide[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {guides.map((g) => (
        <li key={g.path}>
          <Link href={exclusivePathOf(g)} className={`${CARD} flex h-full flex-col p-5 transition-colors hover:border-foreground/30`}>
            <span className="text-[15.5px] font-semibold">{g.h1}</span>
            <span className="mt-1.5 text-[13.5px] leading-snug text-muted-foreground">{g.description}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ExclusiveGuidePage({ g, live }: { g: Guide; live: readonly string[] }) {
  const path = exclusivePathOf(g);
  // a related link to a guide that is switched off (the affiliate programme) is left out
  const related = g.related.filter((p) => !p.startsWith("/earn/") || live.includes(p));
  return (
    <>
      <JsonLd
        data={exclusivePageGraph({
          path,
          title: exclusiveTitleOf(g),
          description: g.description,
          crumb: g.h1,
          extra: [
            ...(g.faqs.length ? [faqLd(g.faqs)] : []),
            ...(g.article
              ? [{ "@type": "Article", headline: g.h1, description: g.description, dateModified: g.updated, author: { "@type": "Organization", name: "Frenzsave" }, publisher: { "@id": "https://www.frenzsave.com/#organization" } }]
              : []),
          ],
        })}
      />
      <article>
        <PageIntro label="Guide" eyebrow="Creator guide" title={g.h1} lead={<p>{g.intro}</p>}>
          <div className="mt-8 flex flex-wrap gap-3">
            <Out href={g.cta.href} className={BUTTON_PRIMARY}>
              {g.cta.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Out>
            <Link href="/#fees" className={BUTTON_SECONDARY}>
              See the fees
            </Link>
          </div>
        </PageIntro>
        <GuideBlocks g={g} />
        {g.faqs.length ? (
          <Section id="faq" title="Questions" className="mt-16">
            <GuideFaq items={g.faqs} />
          </Section>
        ) : null}
        {related.length ? (
          <Section id="related" title="Keep reading" className="mt-16">
            <ul className="grid gap-3 sm:grid-cols-2">
              {related.map((p) => (
                <li key={p}>
                  <Out href={p} className={`${CARD} flex min-h-[4rem] items-center justify-between gap-3 p-5 text-[15px] font-semibold transition-colors hover:border-foreground/30`}>
                    {guideLabel(p)}
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Out>
                </li>
              ))}
            </ul>
          </Section>
        ) : null}
      </article>
      <ClosingCta body="Free to set up. Set your price, post for subscribers, and withdraw to your bank." primary={{ href: exclusiveSiteHref(g.cta.href), label: g.cta.label }} />
    </>
  );
}
