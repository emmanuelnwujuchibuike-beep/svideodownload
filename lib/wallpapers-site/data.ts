import "server-only";

import type { Wallpaper } from "@/lib/wallpapers";
import { listWallpapers } from "@/lib/wallpapers-server";

import { MAIN_SITE_URL, categorySlug } from "./site";

/**
 * The wallpaper library as wallpapers.frenzsave.com shows it: every published wallpaper and its categories, read when a
 * page is (re)generated (hourly), never per visitor and never with a visitor's session.
 *
 * 🔴 Only the REAL library. Without the service key (the GitHub build) the list cannot be read, so this answers null and
 * the pages say nothing rather than showing placeholders; the live server's first regeneration fills them.
 */

export interface ShowcaseCategory {
  slug: string;
  /** the library's own spelling, the most used one */
  name: string;
  count: number;
  items: Wallpaper[];
}

export interface Showcase {
  total: number;
  categories: ShowcaseCategory[];
  newest: Wallpaper[];
}

/** Pure, for the test: the list → categories (most wallpapers first), each with its own wallpapers, newest first. */
export function groupShowcase(items: readonly Wallpaper[]): Showcase {
  const bySlug = new Map<string, { names: Map<string, number>; items: Wallpaper[] }>();
  for (const w of items) {
    const slug = categorySlug(w.category || "");
    if (!slug) continue;
    const entry = bySlug.get(slug) ?? { names: new Map<string, number>(), items: [] as Wallpaper[] };
    entry.names.set(w.category, (entry.names.get(w.category) ?? 0) + 1);
    entry.items.push(w);
    bySlug.set(slug, entry);
  }
  const newestFirst = (a: Wallpaper, b: Wallpaper) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? "") || 0;
  const categories = [...bySlug.entries()]
    .map(([slug, e]) => ({
      slug,
      name: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0]![0],
      count: e.items.length,
      items: [...e.items].sort((a, b) => (Number.isNaN(newestFirst(a, b)) ? 0 : newestFirst(a, b))),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const dated = items.filter((w) => w.createdAt && !Number.isNaN(Date.parse(w.createdAt)));
  return {
    total: items.length,
    categories,
    newest: [...dated].sort((a, b) => Date.parse(b.createdAt!) - Date.parse(a.createdAt!)).slice(0, 24),
  };
}

export async function getShowcase(): Promise<Showcase | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    // the real library only: the built-in placeholders stand in for an empty one in the gallery, never here
    const items = (await listWallpapers(null)).filter((w) => !w.builtIn).map(absolute);
    return items.length ? groupShowcase(items) : null;
  } catch {
    return null;
  }
}

/** A frenzsave.com-relative image address made absolute — on this host a relative /api/ path would only bounce back. */
function absolute(w: Wallpaper): Wallpaper {
  const abs = (u: string) => (u.startsWith("/") ? `${MAIN_SITE_URL}${u}` : u);
  return { ...w, url: abs(w.url), thumbUrl: abs(w.thumbUrl), downloadUrl: abs(w.downloadUrl) };
}

/** "Nature" → "Nature wallpapers"; a category already ending in "wallpapers" is not doubled. */
export function categoryTitle(name: string): string {
  const clean = name.trim().replace(/\b\w/g, (c) => c.toUpperCase());
  return /wallpapers?$/i.test(clean) ? clean : `${clean} wallpapers`;
}
