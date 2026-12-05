import type { Wallpaper } from "@/lib/wallpapers";
import { galleryFor } from "@/lib/wallpapers-site/site";

/*
  A wallpaper grid for the showcase: real thumbnails from the live library, each a link into the gallery on
  frenzsave.com with its category chosen (where it is downloaded). Server-rendered, plain <img> with lazy loading and
  the image's own shape reserved, so nothing shifts as they arrive; descriptive alt text for image search.
*/

export function altOf(w: Wallpaper): string {
  const name = w.name?.trim();
  return name ? `${name} — ${w.category} wallpaper` : `${w.category} wallpaper`;
}

export function WallpaperGrid({ items, eager = 0 }: { items: readonly Wallpaper[]; eager?: number }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((w, i) => {
        const ratio = w.width && w.height ? `${w.width} / ${w.height}` : "9 / 16";
        return (
          <li key={w.id}>
            <a href={galleryFor(w.category)} className="group block overflow-hidden rounded-2xl border border-frenz-line bg-frenz-fill">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={w.thumbUrl || w.url}
                alt={altOf(w)}
                loading={i < eager ? "eager" : "lazy"}
                decoding="async"
                className="block h-auto w-full object-cover transition-transform duration-300 group-hover:scale-[1.02] motion-reduce:transition-none"
                style={{ aspectRatio: ratio, maxHeight: "28rem" }}
              />
            </a>
            <p className="mt-1.5 truncate px-0.5 text-[13px] text-muted-foreground">{w.name || w.category}</p>
          </li>
        );
      })}
    </ul>
  );
}
