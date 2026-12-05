import type { Metadata } from "next";

import { makeSiteSeo } from "@/lib/subsites/seo";

import { AI_SITE_PAGES, AI_SITE_URL } from "./site";

/** ai.frenzsave.com's search and share metadata — the shared subdomain helpers (lib/subsites/seo.ts) bound to Frenz AI. */
const seo = makeSiteSeo({
  url: AI_SITE_URL,
  name: "Frenz AI",
  id: "ai",
  description: "Frenz AI, the creative studio of Frenzsave: AI video, lip sync, text to speech and voice cloning.",
});

export function aiPageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean; type?: "website" | "article"; modifiedTime?: string }): Metadata {
  return seo.pageMetadata(input);
}

export const crumbOf = (path: string) => AI_SITE_PAGES.find((p) => p.path === path)?.label ?? path;

export function aiPageGraph(input: { path: string; title: string; description: string; crumb?: string; extra?: unknown[] }) {
  return seo.pageGraph({ ...input, crumb: input.crumb ?? crumbOf(input.path) });
}

export const aiUrlOf = seo.urlOf;
