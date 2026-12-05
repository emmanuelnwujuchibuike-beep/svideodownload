import type { Metadata } from "next";

import { makeSiteSeo } from "@/lib/subsites/seo";

import { EXCLUSIVE_SITE_URL } from "./site";

/** exclusive.frenzsave.com's search and share metadata — the shared subdomain helpers bound to Frenz Exclusive. */
const seo = makeSiteSeo({
  url: EXCLUSIVE_SITE_URL,
  name: "Frenz Exclusive",
  id: "exclusive",
  description: "Frenz Exclusive: creator subscriptions on Frenzsave. Set a monthly price, post photos and videos only subscribers can open, and withdraw to your bank.",
});

export function exclusivePageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean; type?: "website" | "article"; modifiedTime?: string }): Metadata {
  return seo.pageMetadata(input);
}

export function exclusivePageGraph(input: { path: string; title: string; description: string; crumb: string; extra?: unknown[] }) {
  return seo.pageGraph(input);
}
