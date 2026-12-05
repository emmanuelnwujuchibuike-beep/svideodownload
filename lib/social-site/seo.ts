import type { Metadata } from "next";

import { makeSiteSeo } from "@/lib/subsites/seo";

import { SOCIAL_SITE_URL } from "./site";

/** me.frenzsave.com's search and share metadata — the shared subdomain helpers bound to Frenz Social. */
const seo = makeSiteSeo({
  url: SOCIAL_SITE_URL,
  name: "Frenz Social",
  id: "social",
  description: "Frenz Social: a feed of videos and photos, Explore, creator profiles, friends, chats and stories, inside the Frenzsave app.",
});

export function socialPageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean }): Metadata {
  return seo.pageMetadata(input);
}

export function socialPageGraph(input: { path: string; title: string; description: string; crumb: string; extra?: unknown[] }) {
  return seo.pageGraph(input);
}
