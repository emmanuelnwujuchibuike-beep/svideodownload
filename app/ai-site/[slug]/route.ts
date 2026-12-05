import { subsiteResponse, subsiteNotFound } from "@/lib/subsites/document";
import { AI_DOC } from "@/features/ai-site/document";

import View, { generateMetadata, staticParams } from "./view";

/** This page as plain HTML (lib/subsites/document.ts) — the view is the page component, this route renders it. */
export const dynamic = "force-static";
export const dynamicParams = false;

export async function generateStaticParams() {
  return staticParams();
}

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const { slug } = await ctx.params;
  const params = Promise.resolve({ slug });
  const body = await View({ params });
  if (!body) return subsiteNotFound(AI_DOC);
  return subsiteResponse(AI_DOC, { meta: await generateMetadata({ params }), body, path: `/${slug}` });
}
