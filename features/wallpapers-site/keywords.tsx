import Link from "@/features/subsite/link";
import { KeywordHubView, KeywordPageView, type KeywordChrome } from "@/features/subsite/keyword-page";
import { ClosingCta, JsonLd, OPEN_GALLERY, PageIntro, Section } from "@/features/wallpapers-site/chrome";
import { WallpaperGrid } from "@/features/wallpapers-site/grid";
import { relatedKeywordPages } from "@/lib/subsites/keyword-pages";
import { getShowcase } from "@/lib/wallpapers-site/data";
import { KEYWORD_HUB } from "@/lib/wallpapers-site/keyword-slugs";
import { matchWallpapers, WALLPAPERS_KEYWORD_GROUPS, WALLPAPERS_KEYWORD_PAGES } from "@/lib/wallpapers-site/keywords";
import { wallpapersPageGraph, wallpapersPageMetadata } from "@/lib/wallpapers-site/seo";
import { wallpapersUrl } from "@/lib/wallpapers-site/site";

/**
 * wallpapers.frenzsave.com's keyword pages and their hub (lib/wallpapers-site/keywords.ts). Each page shows the live
 * library's wallpapers that really match it, with the real count — or says plainly that none match yet.
 */

const chrome: KeywordChrome = { Section, PageIntro, ClosingCta, JsonLd, graph: wallpapersPageGraph };
const pathOf = (slug: string) => `/${slug}`;
const SHOWN = 24;

const STEPS = [
  { title: "Find one you like", body: "Browse here, or open the gallery and filter by category and type: Phone, Desktop or Square." },
  { title: "Download it free", body: "No account needed. Free downloads play a short ad while the file transfers; paid plans skip it." },
  { title: "Set it", body: "Open the image on your device and set it as your lock screen, home screen or desktop background." },
];
const CLOSING = "Every wallpaper downloads free from the Frenzsave gallery — signed in or not, on any device.";

export const findWallpapersKeyword = (slug: string) => WALLPAPERS_KEYWORD_PAGES.find((p) => p.slug === slug);

export function wallpapersKeywordMetadata(slug: string) {
  const p = findWallpapersKeyword(slug);
  return p ? wallpapersPageMetadata({ path: pathOf(p.slug), title: p.title, description: p.description }) : {};
}

async function Matches({ slug }: { slug: string }) {
  const p = findWallpapersKeyword(slug)!;
  const showcase = await getShowcase();
  if (!showcase) {
    return (
      <p className="text-[15px] text-muted-foreground">
        The library is loading. <a href={OPEN_GALLERY.href} className="font-semibold text-frenz-violet">{OPEN_GALLERY.label}</a>
      </p>
    );
  }
  const all = showcase.categories.flatMap((c) => c.items);
  const found = matchWallpapers(all, p.match);
  if (!found.length) {
    return (
      <p className="text-[15px] text-muted-foreground">
        No wallpapers in the library match this page yet. <a href={OPEN_GALLERY.href} className="font-semibold text-frenz-violet">{OPEN_GALLERY.label}</a> to see everything.
      </p>
    );
  }
  return (
    <div>
      <p className="mb-5 text-[15px] text-muted-foreground">
        {found.length.toLocaleString("en-US")} matching wallpaper{found.length === 1 ? "" : "s"} in the library{found.length > SHOWN ? `, the newest ${SHOWN} shown` : ""}. Tap one to download it from the gallery.
      </p>
      <WallpaperGrid items={found.slice(0, SHOWN)} />
    </div>
  );
}

export async function WallpapersKeywordPage({ slug }: { slug: string }) {
  const p = findWallpapersKeyword(slug);
  if (!p) return null;
  return (
    <KeywordPageView
      page={p}
      path={pathOf(p.slug)}
      group={WALLPAPERS_KEYWORD_GROUPS.find((g) => g.id === p.group)!}
      chrome={chrome}
      steps={STEPS}
      live={await Matches({ slug })}
      liveTitle={`${p.h1}, from the library`}
      related={relatedKeywordPages(WALLPAPERS_KEYWORD_PAGES, p)}
      hub={{ href: KEYWORD_HUB, label: "All wallpaper collections" }}
      closing={CLOSING}
      pathOf={pathOf}
    />
  );
}

const HUB_TITLE = "Wallpaper collections — by device, style and subject";
const HUB_DESCRIPTION = "Every Frenz Wallpapers collection: iPhone, Android and desktop wallpapers, 4K and HD, dark, minimal and abstract styles, and how-to guides.";
export const wallpapersHubMetadata = wallpapersPageMetadata({ path: KEYWORD_HUB, title: HUB_TITLE, description: HUB_DESCRIPTION });

export function WallpapersKeywordHub() {
  return (
    <>
      <KeywordHubView
        pages={WALLPAPERS_KEYWORD_PAGES}
        groups={WALLPAPERS_KEYWORD_GROUPS}
        chrome={chrome}
        path={KEYWORD_HUB}
        title={HUB_TITLE}
        description={HUB_DESCRIPTION}
        h1="Wallpaper collections"
        lead="Wallpapers for your screen, by style and by subject — each page shows the real matches from the library."
        closing={CLOSING}
        pathOf={pathOf}
        urlOf={wallpapersUrl}
      />
      <p className="mt-6 text-[14px] text-muted-foreground">
        Or browse the <Link href="/" className="font-semibold text-frenz-violet">categories</Link>.
      </p>
    </>
  );
}
