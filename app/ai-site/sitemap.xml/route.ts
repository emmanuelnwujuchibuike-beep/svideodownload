import { AI_SITE_PAGES, aiUrl } from "@/lib/ai-site/site";
import { guideByPath } from "@/lib/seo/guides";
import { AI_KEYWORD_SLUGS } from "@/lib/ai-site/keyword-slugs";

/**
 * ai.frenzsave.com/sitemap.xml — every page (lib/ai-site/site.ts AI_SITE_PAGES). An explainer's <lastmod> is its real
 * last content change (lib/seo/guides.ts `updated`); pricing follows the hourly refresh.
 */
export const revalidate = 3600;

export function GET() {
  const now = new Date().toISOString();
  const urls = AI_SITE_PAGES.map((p) => {
    const g = guideByPath(p.path === "/" ? "/frenz-ai" : `/frenz-ai${p.path}`);
    const lastmod = g ? new Date(`${g.updated}T00:00:00Z`).toISOString() : now;
    return `  <url>\n    <loc>${aiUrl(p.path)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <priority>${p.priority.toFixed(1)}</priority>\n  </url>`;
  });
  // the keyword pages (lib/ai-site/keywords.ts)
  for (const k of AI_KEYWORD_SLUGS) urls.push(`  <url>\n    <loc>${aiUrl(`/${k}`)}</loc>\n    <priority>0.6</priority>\n  </url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
