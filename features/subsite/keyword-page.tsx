import { Check, Lightbulb } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

import Link from "@/features/subsite/link";
import type { KeywordGroup, KeywordPage } from "@/lib/subsites/keyword-pages";

/**
 * One keyword page on any subdomain (lib/subsites/keyword-pages.ts), in that site's own chrome: the page's lead,
 * reasons, the site's steps, tips, whatever is LIVE on that site (`live`), questions and onward links.
 */

type SectionC = ComponentType<{ id: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }>;
type IntroC = ComponentType<{ label?: string; eyebrow: string; title: string; lead: ReactNode; children?: ReactNode }>;
type ClosingC = ComponentType<{ body: string }>;

export interface KeywordChrome {
  Section: SectionC;
  PageIntro: IntroC;
  ClosingCta: ClosingC;
  JsonLd: ComponentType<{ data: unknown }>;
  /** the site's page graph for this path */
  graph: (input: { path: string; title: string; description: string; crumb: string; extra?: unknown[] }) => unknown;
}

const PILL = "inline-block rounded-full border border-frenz-line px-3.5 py-1.5 text-[13.5px] font-medium hover:bg-frenz-fill";

export function KeywordPageView({
  page: p,
  path,
  group,
  chrome: { Section, PageIntro, ClosingCta, JsonLd, graph },
  steps,
  live,
  liveTitle,
  related,
  hub,
  closing,
  pathOf,
}: {
  page: KeywordPage;
  path: string;
  group: KeywordGroup;
  chrome: KeywordChrome;
  steps: readonly { title: string; body: string }[];
  live?: ReactNode;
  liveTitle?: string;
  related: readonly KeywordPage[];
  hub: { href: string; label: string };
  closing: string;
  pathOf: (slug: string) => string;
}) {
  return (
    <>
      <JsonLd
        data={graph({
          path,
          title: p.title,
          description: p.description,
          crumb: p.h1,
          extra: [
            { "@type": "FAQPage", mainEntity: p.faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
            { "@type": "HowTo", name: p.h1, step: steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.title, text: s.body })) },
          ],
        })}
      />
      <PageIntro label={p.h1} eyebrow={group.title} title={p.h1} lead={<p>{p.lead}</p>} />

      <Section id="why" title={`Why Frenzsave for ${p.keyword}`}>
        <div className="grid gap-4 md:grid-cols-2">
          {p.why.map((w) => (
            <div key={w.slice(0, 40)} className="rounded-[22px] border border-frenz-line p-6">
              <Lightbulb className="h-5 w-5 text-frenz-violet" aria-hidden />
              <p className="mt-3 text-[15px] leading-relaxed">{w}</p>
            </div>
          ))}
        </div>
      </Section>

      {live ? (
        <Section id="live" title={liveTitle ?? "Live now"}>
          {live}
        </Section>
      ) : null}

      <Section id="steps" title="How it works">
        <ol className="grid gap-4 md:grid-cols-2">
          {steps.map((s, i) => (
            <li key={s.title} className="rounded-[22px] border border-frenz-line p-6">
              <span className="font-brand text-[1.4rem] font-bold tabular-nums text-frenz-violet">{i + 1}</span>
              <h3 className="mt-2 text-[16px] font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="tips" title={`Tips: ${p.keyword}`}>
        <ul className="grid gap-3">
          {p.tips.map((t) => (
            <li key={t} className="flex gap-3 text-[15px] leading-relaxed">
              <Check className="mt-1 h-4 w-4 shrink-0 text-frenz-violet" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
      </Section>

      <Section id="faq" title="Questions">
        <div className="divide-y divide-frenz-line rounded-[22px] border border-frenz-line">
          {p.faq.map((f) => (
            <details key={f.q} className="group px-6 py-4">
              <summary className="cursor-pointer list-none text-[15.5px] font-semibold">{f.q}</summary>
              <p className="mt-2 text-[14.5px] leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section id="related" title="Related">
        <ul className="flex flex-wrap gap-2">
          {related.map((r) => (
            <li key={r.slug}>
              <Link href={pathOf(r.slug)} className={PILL}>
                {r.h1}
              </Link>
            </li>
          ))}
          <li>
            <Link href={hub.href} className={`${PILL} font-semibold text-frenz-violet`}>
              {hub.label}
            </Link>
          </li>
        </ul>
      </Section>

      <ClosingCta body={closing} />
    </>
  );
}

/** The hub: every keyword page of a site, by group. */
export function KeywordHubView({
  pages,
  groups,
  chrome: { Section, PageIntro, ClosingCta, JsonLd, graph },
  path,
  title,
  description,
  h1,
  lead,
  closing,
  pathOf,
  urlOf,
}: {
  pages: readonly KeywordPage[];
  groups: readonly KeywordGroup[];
  chrome: KeywordChrome;
  path: string;
  title: string;
  description: string;
  h1: string;
  lead: string;
  closing: string;
  pathOf: (slug: string) => string;
  urlOf: (path: string) => string;
}) {
  return (
    <>
      <JsonLd
        data={graph({
          path,
          title,
          description,
          crumb: h1,
          extra: [{ "@type": "ItemList", itemListElement: pages.map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.h1, url: urlOf(pathOf(p.slug)) })) }],
        })}
      />
      <PageIntro label={h1} eyebrow="Guides" title={h1} lead={<p>{lead}</p>} />
      {groups.map((g) => (
        <Section key={g.id} id={g.id} title={g.title} lead={g.lead}>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pages
              .filter((p) => p.group === g.id)
              .map((p) => (
                <li key={p.slug}>
                  <Link href={pathOf(p.slug)} className="block h-full rounded-[22px] border border-frenz-line p-5 hover:bg-frenz-fill">
                    <span className="block text-[15.5px] font-semibold">{p.h1}</span>
                    <span className="mt-1.5 block text-[13.5px] leading-relaxed text-muted-foreground">{p.lead}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </Section>
      ))}
      <ClosingCta body={closing} />
    </>
  );
}
