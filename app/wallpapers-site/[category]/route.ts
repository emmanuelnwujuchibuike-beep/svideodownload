import { subsiteResponse, subsiteNotFound } from "@/lib/subsites/document";
import { WALLPAPERS_DOC } from "@/features/wallpapers-site/document";
import { WallpapersKeywordPage, findWallpapersKeyword, wallpapersKeywordMetadata } from "@/features/wallpapers-site/keywords";

import View, { generateMetadata, staticParams } from "./view";

/**
 * This page as plain HTML (lib/subsites/document.ts) — the view is the page component, this route renders it. A path is a
 * keyword page (lib/wallpapers-site/keywords.ts) when it names one, otherwise a category of the live library.
 */
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  return staticParams();
}

export async function GET(_request: Request, ctx: { params: Promise<{ category: string }> }) {
  const { category } = await ctx.params;
  if (findWallpapersKeyword(category)) return subsiteResponse(WALLPAPERS_DOC, { meta: wallpapersKeywordMetadata(category), body: await WallpapersKeywordPage({ slug: category }), path: `/${category}` });
  const params = Promise.resolve({ category });
  const body = await View({ params });
  if (!body) return subsiteNotFound(WALLPAPERS_DOC);
  return subsiteResponse(WALLPAPERS_DOC, { meta: await generateMetadata({ params }), body, path: `/${category}` });
}
