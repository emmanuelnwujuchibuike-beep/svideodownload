import type { Metadata } from "next";

import { AiGuidePage, aiPathOf, aiTitleOf } from "@/features/ai-site/guide";
import { AI_GUIDE_SLUGS } from "@/lib/ai-site/site";
import { aiPageMetadata, crumbOf } from "@/lib/ai-site/seo";
import { guideByPath } from "@/lib/seo/guides";

/**
 * ai.frenzsave.com/<slug> — one Frenz AI tool explainer, the Kling page or a tutorial, from lib/seo/guides.ts.
 * Static; every slug is built at build time and any other is a real 404.
 */

const find = (slug: string) => ((AI_GUIDE_SLUGS as readonly string[]).includes(slug) ? guideByPath(`/frenz-ai/${slug}`) : undefined);

export function staticParams() {
  return AI_GUIDE_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = find((await params).slug);
  return g ? aiPageMetadata({ path: aiPathOf(g), title: aiTitleOf(g), description: g.description, absoluteTitle: true, type: g.article ? "article" : "website", modifiedTime: g.article ? g.updated : undefined }) : {};
}

export default async function AiGuideRoute({ params }: { params: Promise<{ slug: string }> }) {
  const g = find((await params).slug);
  if (!g) return null;
  return <AiGuidePage g={g} label={crumbOf(aiPathOf(g))} />;
}
