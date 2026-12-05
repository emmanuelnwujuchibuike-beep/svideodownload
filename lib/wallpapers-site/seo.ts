import type { Metadata } from "next";

import { makeSiteSeo } from "@/lib/subsites/seo";

import { WALLPAPERS_SITE_URL } from "./site";

/** wallpapers.frenzsave.com's search and share metadata — the shared subdomain helpers bound to the showcase. */
const seo = makeSiteSeo({
  url: WALLPAPERS_SITE_URL,
  name: "Frenz Wallpapers",
  id: "wallpapers",
  description: "Free full-resolution wallpapers for phone, tablet and desktop, by category, from the Frenzsave gallery.",
});

export function wallpapersPageMetadata(input: { path: string; title: string; description: string; absoluteTitle?: boolean }): Metadata {
  return seo.pageMetadata(input);
}

export function wallpapersPageGraph(input: { path: string; title: string; description: string; crumb: string; extra?: unknown[] }) {
  return seo.pageGraph(input);
}

export const wallpapersUrlOf = seo.urlOf;
