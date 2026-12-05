import { getShowcase } from "@/lib/wallpapers-site/data";
import { wallpapersUrl } from "@/lib/wallpapers-site/site";
import { KEYWORD_HUB, WALLPAPERS_KEYWORD_SLUGS } from "@/lib/wallpapers-site/keyword-slugs";

/**
 * wallpapers.frenzsave.com/sitemap.xml — an IMAGE sitemap: the home and every category page, each listing the real
 * wallpapers it shows (<image:image>), so the library can be found in image search. Rebuilt hourly from the live list.
 * Google reads at most 1,000 images per page entry.
 */
export const revalidate = 3600;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET() {
  const showcase = await getShowcase();
  const entries: { loc: string; lastmod: string | null; images: string[] }[] = [];
  const newestDate = (items: { createdAt?: string | null }[]) => items.map((w) => w.createdAt).filter(Boolean).sort().at(-1) ?? null;
  if (showcase) {
    entries.push({ loc: wallpapersUrl("/"), lastmod: newestDate(showcase.newest), images: showcase.newest.map((w) => w.url) });
    for (const c of showcase.categories) entries.push({ loc: wallpapersUrl(`/${c.slug}`), lastmod: newestDate(c.items), images: c.items.slice(0, 1000).map((w) => w.url) });
  } else {
    entries.push({ loc: wallpapersUrl("/"), lastmod: null, images: [] });
  }
  // the keyword pages and their hub (lib/wallpapers-site/keywords.ts)
  for (const path of [KEYWORD_HUB, ...WALLPAPERS_KEYWORD_SLUGS.map((k) => `/${k}`)]) entries.push({ loc: wallpapersUrl(path), lastmod: null, images: [] });
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${entries
  .map(
    (e) =>
      `  <url>\n    <loc>${esc(e.loc)}</loc>\n${e.lastmod ? `    <lastmod>${new Date(e.lastmod).toISOString()}</lastmod>\n` : ""}${e.images.map((i) => `    <image:image><image:loc>${esc(i)}</image:loc></image:image>\n`).join("")}  </url>`,
  )
  .join("\n")}
</urlset>
`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
