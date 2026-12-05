import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";

import { BUTTON_PRIMARY, BUTTON_SECONDARY, ClosingCta, JsonLd, OPEN_GALLERY, Section } from "@/features/wallpapers-site/chrome";
import { WallpaperGrid, altOf } from "@/features/wallpapers-site/grid";
import { WALLPAPERS_FAQ, WALLPAPERS_SECTIONS } from "@/lib/seo/wallpapers";
import { getShowcase } from "@/lib/wallpapers-site/data";
import { WALLPAPERS_SITE_URL } from "@/lib/wallpapers-site/site";
import { wallpapersPageGraph, wallpapersPageMetadata } from "@/lib/wallpapers-site/seo";

/** Static, rebuilt hourly from the live library. */
export const revalidate = 3600;

const TITLE = "Free HD wallpapers for phone and desktop · Frenz Wallpapers";
const DESCRIPTION =
  "Free full-resolution wallpapers for phone, tablet and desktop, sorted by category — nature, anime, space, cars and more. Browse here, then download from the Frenzsave gallery.";

export const metadata = wallpapersPageMetadata({ path: "/", title: TITLE, description: DESCRIPTION, absoluteTitle: true });

/** The gallery's explainers that are true off the gallery page too: setting a wallpaper, and the licence. */
const SECTIONS = WALLPAPERS_SECTIONS.filter((s) => s.id !== "about");

export default async function WallpapersHome() {
  const showcase = await getShowcase();
  return (
    <>
      <JsonLd
        data={wallpapersPageGraph({
          path: "/",
          title: TITLE,
          description: DESCRIPTION,
          crumb: "Frenz Wallpapers",
          extra: [
            { "@type": "FAQPage", mainEntity: WALLPAPERS_FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
            ...(showcase
              ? [
                  {
                    "@type": "CollectionPage",
                    "@id": `${WALLPAPERS_SITE_URL}/#collection`,
                    name: "Frenz Wallpapers",
                    hasPart: showcase.categories.map((c) => ({ "@type": "CollectionPage", name: c.name, url: `${WALLPAPERS_SITE_URL}/${c.slug}` })),
                    image: showcase.newest.slice(0, 12).map((w) => ({ "@type": "ImageObject", contentUrl: w.url, thumbnailUrl: w.thumbUrl, name: altOf(w), ...(w.width && w.height ? { width: w.width, height: w.height } : {}) })),
                  },
                ]
              : []),
          ],
        })}
      />

      <section aria-labelledby="hero" className="pb-6 pt-12 sm:pt-20">
        <p className="text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">Frenz Wallpapers</p>
        <h1 id="hero" className="mt-4 max-w-4xl font-brand text-[2.6rem] font-bold leading-[1.04] tracking-[-0.04em] sm:text-[4.25rem]">
          Free HD wallpapers for <span className="text-frenz-violet">phone and desktop.</span>
        </h1>
        <p className="mt-6 max-w-2xl text-[18px] leading-relaxed text-foreground/75">
          {showcase
            ? `${showcase.total.toLocaleString("en-US")} full-resolution wallpapers in ${showcase.categories.length} categories, free to download for your own phone, tablet and computer.`
            : "Full-resolution wallpapers, free to download for your own phone, tablet and computer."}{" "}
          Browse by category here, then download from the Frenzsave gallery.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <a href={OPEN_GALLERY.href} className={BUTTON_PRIMARY}>
            {OPEN_GALLERY.label} <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
          <a href="#categories" className={BUTTON_SECONDARY}>
            Browse categories
          </a>
        </div>
      </section>

      {showcase?.categories.length ? (
        <Section id="categories" title="Categories">
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {showcase.categories.map((c) => (
              <li key={c.slug}>
                <Link href={`/${c.slug}`} className="group block overflow-hidden rounded-[22px] border border-frenz-line transition-colors hover:border-foreground/30">
                  <div className="grid aspect-[4/3] grid-cols-2 gap-px bg-frenz-line">
                    {c.items.slice(0, 4).map((w) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={w.id} src={w.thumbUrl || w.url} alt={altOf(w)} loading="lazy" decoding="async" className="h-full w-full bg-frenz-fill object-cover" />
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 p-4">
                    <span className="text-[15px] font-semibold">{c.name}</span>
                    <span className="text-[13px] tabular-nums text-muted-foreground">{c.count.toLocaleString("en-US")}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {showcase?.newest.length ? (
        <Section id="newest" title="Newest wallpapers" lead="The latest additions to the library. Tap one to open it in the gallery.">
          <WallpaperGrid items={showcase.newest.slice(0, 12)} eager={4} />
          <a href={OPEN_GALLERY.href} className={`${BUTTON_SECONDARY} mt-6`}>
            See every wallpaper <ArrowRight className="h-4 w-4" aria-hidden />
          </a>
        </Section>
      ) : null}

      {SECTIONS.map((s) => (
        <Section key={s.id} id={s.id} title={s.heading}>
          <div className="max-w-3xl space-y-4 text-[16px] leading-relaxed text-foreground/85">
            {s.paragraphs.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </Section>
      ))}

      <Section id="faq" title="Questions">
        <div className="divide-y divide-frenz-line rounded-[22px] border border-frenz-line">
          {WALLPAPERS_FAQ.map(({ q, a }) => (
            <details key={q} className="group px-5 py-1">
              <summary className="flex min-h-[3.25rem] cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                {q}
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
              </summary>
              <p className="pb-4 text-[14.5px] leading-relaxed text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </Section>

      <ClosingCta body="Every wallpaper downloads free from the Frenzsave gallery — signed in or not, on any device." />
    </>
  );
}
