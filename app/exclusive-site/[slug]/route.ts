import { subsiteNotFound, subsiteResponse } from "@/lib/subsites/document";
import { EXCLUSIVE_DOC } from "@/features/exclusive-site/document";

import { findGuide, guideMetadata, GuideView } from "./view";

/**
 * exclusive.frenzsave.com/<slug> — one earning guide, from the live fee settings (lib/seo/earn-guides.ts). Built on its
 * first visit and rebuilt at most hourly; a slug that is not a live guide is a real 404.
 */
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return [];
}

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const found = await findGuide(slug);
  if (!found) return subsiteNotFound(EXCLUSIVE_DOC);
  return subsiteResponse(EXCLUSIVE_DOC, { meta: guideMetadata(found.guide), body: GuideView(found), path: `/${slug}` });
}
