import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BUTTON_PRIMARY, ClosingCta, JsonLd, PageIntro, Section } from "@/features/wallpapers-site/chrome";
import { WallpaperGrid, altOf } from "@/features/wallpapers-site/grid";
import { categoryTitle, getShowcase } from "@/lib/wallpapers-site/data";
import { galleryFor, wallpapersUrl } from "@/lib/wallpapers-site/site";
import { wallpapersPageGraph, wallpapersPageMetadata } from "@/lib/wallpapers-site/seo";

/**
 * wallpapers.frenzsave.com/<category> — one category of the live library: its real wallpapers, an image list for
 * search, and the way into the gallery with that category chosen. Built for every category the library has, rebuilt
 * hourly; a category the library does not have answers 404 (a new one is built on its first visit).
 */
export const revalidate = 3600;
export const dynamicParams = true;

async function find(slug: string) {
  const showcase = await getShowcase();
  const category = showcase?.categories.find((c) => c.slug === slug) ?? null;
  return { showcase, category };
}

export async function generateStaticParams() {
  const showcase = await getShowcase();
  return (showcase?.categories ?? []).map((c) => ({ category: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await find((await params).category);
  if (!category) return {};
  const title = `Free ${categoryTitle(category.name)} — HD for phone and desktop`;
  const description = `${category.count.toLocaleString("en-US")} free ${categoryTitle(category.name).toLowerCase()} in full resolution, for phone, tablet and desktop. Browse them here and download from the Frenzsave gallery.`;
  return wallpapersPageMetadata({ path: `/${category.slug}`, title, description });
}

export default async function CategoryPage({ params }: { params: Promise<{ category: string }> }) {
  const { showcase, category } = await find((await params).category);
  if (!showcase || !category) notFound();
  const name = categoryTitle(category.name);
  const title = `Free ${name} — HD for phone and desktop`;
  const description = `${category.count.toLocaleString("en-US")} free ${name.toLowerCase()} in full resolution, for phone, tablet and desktop.`;
  const others = showcase.categories.filter((c) => c.slug !== category.slug).slice(0, 12);

  return (
    <>
      <JsonLd
        data={wallpapersPageGraph({
          path: `/${category.slug}`,
          title,
          description,
          crumb: category.name,
          extra: [
            {
              "@type": "CollectionPage",
              name,
              url: wallpapersUrl(`/${category.slug}`),
              numberOfItems: category.count,
              image: category.items.slice(0, 30).map((w) => ({ "@type": "ImageObject", contentUrl: w.url, thumbnailUrl: w.thumbUrl, name: altOf(w), ...(w.width && w.height ? { width: w.width, height: w.height } : {}) })),
            },
          ],
        })}
      />
      <PageIntro
        label={category.name}
        eyebrow="Wallpapers"
        title={`Free ${name}`}
        lead={
          <p>
            {category.count.toLocaleString("en-US")} {name.toLowerCase()} in full resolution, free to download for your own phone, tablet and computer. Tap any of them to open it in
            the Frenzsave gallery and download it.
          </p>
        }
      >
        <div className="mt-8">
          <a href={galleryFor(category.name)} className={BUTTON_PRIMARY}>
            Download {name.toLowerCase()} <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        </div>
      </PageIntro>

      <section aria-label={name} className="mt-10">
        <WallpaperGrid items={category.items.slice(0, 60)} eager={4} />
        {category.count > 60 ? (
          <a href={galleryFor(category.name)} className="mt-6 inline-flex min-h-[2.75rem] items-center gap-1.5 text-[14.5px] font-semibold text-frenz-violet">
            See all {category.count.toLocaleString("en-US")} in the gallery <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        ) : null}
      </section>

      {others.length ? (
        <Section id="more" title="More categories">
          <ul className="flex flex-wrap gap-2">
            {others.map((c) => (
              <li key={c.slug}>
                <Link href={`/${c.slug}`} className="inline-flex min-h-[2.5rem] items-center gap-2 rounded-full border border-frenz-line px-4 text-[14px] font-medium hover:bg-frenz-fill">
                  {c.name} <span className="tabular-nums text-muted-foreground">{c.count.toLocaleString("en-US")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <ClosingCta body="Every wallpaper downloads free from the Frenzsave gallery — signed in or not, on any device." primary={{ href: galleryFor(category.name), label: `Open ${category.name} in the gallery` }} />
    </>
  );
}
