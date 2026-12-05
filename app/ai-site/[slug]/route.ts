import { subsiteResponse, subsiteNotFound } from "@/lib/subsites/document";
import { AI_DOC } from "@/features/ai-site/document";
import { AiKeywordPage, aiKeywordMetadata, findAiKeyword } from "@/features/ai-site/keywords";
import { AI_KEYWORD_SLUGS } from "@/lib/ai-site/keyword-slugs";

import View, { generateMetadata, staticParams } from "./view";

/**
 * This page as plain HTML (lib/subsites/document.ts) — the view is the page component, this route renders it. A slug
 * is a tool guide (./view.tsx) or a keyword page (lib/ai-site/keywords.ts).
 */
export const dynamic = "force-static";
export const dynamicParams = false;

export async function generateStaticParams() {
  return [...staticParams(), ...AI_KEYWORD_SLUGS.map((slug) => ({ slug }))];
}

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (findAiKeyword(slug)) return subsiteResponse(AI_DOC, { meta: aiKeywordMetadata(slug), body: AiKeywordPage({ slug }), path: `/${slug}` });
  const params = Promise.resolve({ slug });
  const body = await View({ params });
  if (!body) return subsiteNotFound(AI_DOC);
  return subsiteResponse(AI_DOC, { meta: await generateMetadata({ params }), body, path: `/${slug}` });
}
