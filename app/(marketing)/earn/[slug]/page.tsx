import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GuidePage, guideMetadata } from "@/features/seo/guide-page";
import { liveEarnGuides } from "@/lib/seo/earn-facts";
import { guideSlug, guidesIn } from "@/lib/seo/guides";

/**
 * /earn/<slug> — the public earning guides (owner, 2026-11-06). Static, exactly like /earn: the fees are the live admin
 * settings read at build, an admin save regenerates every page, and the daily revalidate is the backstop. A visitor costs
 * nothing but the static file. /earn/start is a route handler beside this segment and wins over it, and
 * `dynamicParams = false` makes every other slug a real 404.
 */
export const dynamic = "force-static";
export const dynamicParams = false;
export const revalidate = 86400;

const find = async (slug: string) => (await liveEarnGuides()).find((g) => guideSlug(g) === slug);

export function generateStaticParams() {
  return guidesIn("earn").map((g) => ({ slug: guideSlug(g)! }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const g = await find((await params).slug);
  return g ? guideMetadata(g) : {};
}

export default async function EarnGuideRoute({ params }: { params: Promise<{ slug: string }> }) {
  const g = await find((await params).slug);
  if (!g) notFound();
  return <GuidePage guide={g} />;
}
