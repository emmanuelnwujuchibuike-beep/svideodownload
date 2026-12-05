import { DOWNLOAD_KEYWORD_SLUGS } from "@/lib/download-site/keyword-slugs";
import { DOWNLOAD_PAGE_SLUGS, downloadUrl } from "@/lib/download-site/site";
import { getDownloadGuide } from "@/lib/seo/download-guides";
import { getSeoPage } from "@/lib/seo/seo-pages";

/**
 * download.frenzsave.com/sitemap.xml — the home, /guides and every downloader page and guide that renders here. A
 * guide carries its real last-change date; nothing carries a build date.
 */
export const dynamic = "force-static";

export function GET() {
  const entries: { loc: string; lastmod?: string; priority: number }[] = [
    { loc: downloadUrl("/"), priority: 1 },
    { loc: downloadUrl("/guides"), priority: 0.8 },
  ];
  for (const slug of DOWNLOAD_PAGE_SLUGS) {
    const guide = getDownloadGuide(slug);
    if (!guide && !getSeoPage(slug)) continue;
    entries.push({ loc: downloadUrl(`/${slug}`), lastmod: guide?.updated, priority: guide ? 0.8 : 0.9 });
  }
  // the keyword pages (lib/download-site/keywords.ts)
  for (const slug of DOWNLOAD_KEYWORD_SLUGS) entries.push({ loc: downloadUrl(`/${slug}`), priority: 0.7 });
  const urls = entries.map((e) => `  <url>\n    <loc>${e.loc}</loc>${e.lastmod ? `\n    <lastmod>${e.lastmod}</lastmod>` : ""}\n    <priority>${e.priority.toFixed(1)}</priority>\n  </url>`);
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
}
