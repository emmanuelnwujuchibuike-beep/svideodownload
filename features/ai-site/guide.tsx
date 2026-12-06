import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "@/features/subsite/link";
import type { ReactNode } from "react";

import { aiSiteHref } from "@/lib/ai-site/site";
import { aiPageGraph } from "@/lib/ai-site/seo";
import { guideLabel, type Guide } from "@/lib/seo/guides";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, PageIntro, Section } from "./chrome";

/*
  One Frenz AI explainer on ai.frenzsave.com, from the ONE content source (lib/seo/guides.ts — every claim held to the
  product by its tests). Server-rendered, no client code. Links between explainers stay on this site; a tool link
  leaves for frenzsave.com, where the sign-in is (lib/ai-site/site.ts aiSiteHref).
*/

const CARD = "rounded-[22px] border border-frenz-line";

/** The guide's own title for the browser tab — the brand once, as Frenz AI. */
export function aiTitleOf(g: Guide): string {
  // the hub reads "Frenz AI — … | Frenzsave": the brand already leads, so the old site suffix simply goes
  return g.title.replace(/\s*\|\s*Frenzsave$/, "");
}

/** The path a guide has on this site: `/frenz-ai/lip-sync` → `/lip-sync`, the hub → `/`. */
export function aiPathOf(g: Guide): string {
  return aiSiteHref(g.path);
}

function Out({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  const to = aiSiteHref(href);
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

export function GuideFaq({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className={`${CARD} divide-y divide-frenz-line`}>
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

export const faqLd = (items: readonly { q: string; a: string }[]) => ({
  "@type": "FAQPage",
  mainEntity: items.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});

/** The guide's blocks: paragraphs, numbered steps, bullets — exactly the words lib/seo/guides.ts holds. */
export function GuideBlocks({ g }: { g: Guide }) {
  return (
    <>
      {g.blocks.map((b, i) => (
        <Section key={b.h2} id={`part-${i + 1}`} title={b.h2} className="mt-14">
          <div className="max-w-3xl space-y-4 text-[16px] leading-relaxed text-foreground/85">
            {b.paragraphs?.map((p) => (
              <p key={p}>{p}</p>
            ))}
            {b.steps ? (
              <ol className="space-y-3">
                {b.steps.map((s, n) => (
                  <li key={s} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-frenz-fill font-brand text-[13px] font-bold tabular-nums text-frenz-violet">{n + 1}</span>
                    <span className="pt-0.5">{s}</span>
                  </li>
                ))}
              </ol>
            ) : null}
            {b.bullets ? (
              <ul className="list-disc space-y-2 pl-5 marker:text-frenz-violet">
                {b.bullets.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </Section>
      ))}
    </>
  );
}

export function RelatedGuides({ paths }: { paths: readonly string[] }) {
  if (!paths.length) return null;
  return (
    <Section id="related" title="Keep reading" className="mt-16">
      <ul className="grid gap-3 sm:grid-cols-2">
        {paths.map((p) => (
          <li key={p}>
            <Out href={p} className={`${CARD} flex min-h-[4rem] items-center justify-between gap-3 p-5 text-[15px] font-semibold transition-colors hover:border-foreground/30`}>
              {guideLabel(p)}
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Out>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** A tool or tutorial page on ai.frenzsave.com. */
export function AiGuidePage({ g, label, children }: { g: Guide; label: string; children?: ReactNode }) {
  const path = aiPathOf(g);
  return (
    <>
      <JsonLd
        data={aiPageGraph({
          path,
          title: aiTitleOf(g),
          description: g.description,
          crumb: label,
          extra: [
            ...(g.faqs.length ? [faqLd(g.faqs)] : []),
            ...(g.article
              ? [{ "@type": "Article", headline: g.h1, description: g.description, dateModified: g.updated, author: { "@type": "Organization", name: "Frenzsave" }, publisher: { "@id": "https://www.frenzsave.com/#organization" } }]
              : []),
          ],
        })}
      />
      <article>
        <PageIntro label={label} eyebrow={g.article ? "Guide" : "Frenz AI"} title={g.h1} lead={<p>{g.intro}</p>}>
          <div className="mt-8 flex flex-wrap gap-3">
            <Out href={g.cta.href} className={BUTTON_PRIMARY}>
              {g.cta.label} <ArrowRight className="h-4 w-4" aria-hidden />
            </Out>
            <Link href="/pricing" className={BUTTON_SECONDARY}>
              See pricing
            </Link>
          </div>
        </PageIntro>
        <GuideBlocks g={g} />
        {children}
        {g.faqs.length ? (
          <Section id="faq" title="Questions" className="mt-16">
            <GuideFaq items={g.faqs} />
          </Section>
        ) : null}
        <RelatedGuides paths={g.related} />
      </article>
      <ClosingCta body="Create from a prompt, a photo, a video or a script — you see the exact price before anything is made." primary={{ href: aiSiteHref(g.cta.href), label: g.cta.label }} />
    </>
  );
}
