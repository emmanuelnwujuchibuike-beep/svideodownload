import { exclusiveUrl } from "@/lib/exclusive-site/site";
import { EXCLUSIVE_KEYWORD_SLUGS, KEYWORD_HUB } from "@/lib/exclusive-site/keyword-slugs";
import { liveEarnGuides } from "@/lib/seo/earn-facts";
import { exclusivePathOf } from "@/features/exclusive-site/guide";

/**
 * exclusive.frenzsave.com/sitemap.xml — the overview and every LIVE earning guide (the affiliate guide only while the
 * programme is on), each guide with its content's real last-change date. Rebuilt hourly.
 */
export const revalidate = 3600;

export async function GET() {
  const now = new Date().toISOString();
  const guides = (await liveEarnGuides()).filter((g) => g.path.startsWith("/earn/"));
  const entries = [
    { loc: exclusiveUrl("/"), lastmod: now, priority: 1 },
    ...guides.map((g) => ({ loc: exclusiveUrl(exclusivePathOf(g)), lastmod: new Date(`${g.updated}T00:00:00Z`).toISOString(), priority: 0.7 })),
    // the keyword pages and their hub (lib/exclusive-site/keywords.ts)
    { loc: exclusiveUrl(KEYWORD_HUB), lastmod: now, priority: 0.6 },
    ...EXCLUSIVE_KEYWORD_SLUGS.map((k) => ({ loc: exclusiveUrl(`/${k}`), lastmod: now, priority: 0.6 })),
  ];
  const urls = entries.map((e) => `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <priority>${e.priority.toFixed(1)}</priority>\n  </url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
