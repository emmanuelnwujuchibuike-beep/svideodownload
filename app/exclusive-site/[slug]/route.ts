import { subsiteNotFound, subsiteResponse } from "@/lib/subsites/document";
import { EXCLUSIVE_DOC } from "@/features/exclusive-site/document";
import { ExclusiveKeywordPage, exclusiveKeywordMetadata, findExclusiveKeyword } from "@/features/exclusive-site/keywords";

import { findGuide, guideMetadata, GuideView } from "./view";

/**
 * exclusive.frenzsave.com/<slug> — one earning guide, from the live fee settings (lib/seo/earn-guides.ts), or one keyword
 * page (lib/exclusive-site/keywords.ts). Built on its first visit and rebuilt at most hourly; any other slug is a real 404.
 */
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  if (findExclusiveKeyword(slug)) return subsiteResponse(EXCLUSIVE_DOC, { meta: exclusiveKeywordMetadata(slug), body: await ExclusiveKeywordPage({ slug }), path: `/${slug}` });
  const found = await findGuide(slug);
  if (!found) return subsiteNotFound(EXCLUSIVE_DOC);
  return subsiteResponse(EXCLUSIVE_DOC, { meta: guideMetadata(found.guide), body: GuideView(found), path: `/${slug}` });
}
