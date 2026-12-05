import { BadgeCheck, Eye, Heart, Image as ImageIcon, Play } from "lucide-react";

import type { ShowcaseAuthor, ShowcaseCreator, ShowcasePost } from "@/lib/social-site/data";
import { creatorPath } from "@/lib/social-site/site";

/*
  Frenz Social's public cards: real posts and creators from the live app (lib/social-site/data.ts — only accounts that
  are public and allow search engines). Server-rendered plain HTML: <img> with lazy loading and the tile's shape
  reserved, so nothing shifts as covers arrive. A post opens in the app on frenzsave.com; a creator opens their page here.
*/

const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);

export function Avatar({ author, size }: { author: Pick<ShowcaseAuthor, "displayName" | "avatarUrl">; size: number }) {
  const style = { width: size, height: size };
  return author.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={author.avatarUrl} alt="" width={size} height={size} loading="lazy" decoding="async" className="shrink-0 rounded-full bg-frenz-fill object-cover" style={style} />
  ) : (
    <span aria-hidden className="flex shrink-0 items-center justify-center rounded-full bg-frenz-violet/10 font-semibold text-frenz-violet" style={{ ...style, fontSize: size * 0.42 }}>
      {author.displayName.trim().charAt(0).toUpperCase() || "F"}
    </span>
  );
}

export function Verified() {
  return <BadgeCheck className="h-4 w-4 shrink-0 text-frenz-violet" aria-label="Verified" />;
}

function altOf(p: ShowcasePost): string {
  const what = p.kind === "video" ? "Video" : "Photo";
  const by = p.author ? ` by ${p.author.displayName} (@${p.author.handle})` : "";
  return p.title?.trim() ? `${p.title.trim()} — ${what.toLowerCase()}${by}` : `${what}${by}`;
}

export function PostGrid({ posts, eager = 0, showAuthor = true }: { posts: readonly ShowcasePost[]; eager?: number; showAuthor?: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {posts.map((p, i) => (
        <li key={p.id} className="min-w-0">
          {/* History's tile (features/history/media-gallery.tsx): a 3:4 cover on a dark ground. A tap opens it in place
              (player-script.ts reads data-media); without the script the link opens the post in the app. */}
          <a
            href={p.appHref}
            data-media={p.media ?? undefined}
            data-kind={p.kind}
            data-poster={p.image ?? undefined}
            data-app={p.appHref}
            className="group relative block aspect-[3/4] overflow-hidden rounded-2xl bg-neutral-900"
            aria-label={altOf(p)}
          >
            {p.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.image}
                alt={altOf(p)}
                loading={i < eager ? "eager" : "lazy"}
                fetchPriority={i < 2 && eager > 0 ? "high" : undefined}
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none"
              />
            ) : p.kind === "video" && p.media ? (
              /* no stored cover: the video's own first frame, as the app's grids draw it */
              <video src={`${p.media}#t=0.1`} preload="metadata" muted playsInline aria-hidden className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
            ) : (
              <span aria-hidden className="absolute inset-0 flex items-center justify-center text-white/60">
                {p.kind === "video" ? <Play className="h-8 w-8" /> : <ImageIcon className="h-8 w-8" />}
              </span>
            )}
            {p.kind === "video" ? (
              <span aria-hidden className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white">
                <Play className="h-3.5 w-3.5 fill-current" />
              </span>
            ) : null}
            <span className="absolute inset-x-0 bottom-0 flex items-center gap-3 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-8 text-[12px] font-semibold text-white">
              <span className="inline-flex items-center gap-1">
                <Eye className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">Views</span>
                {compact(p.views)}
              </span>
              <span className="inline-flex items-center gap-1">
                <Heart className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">Likes</span>
                {compact(p.likes)}
              </span>
            </span>
          </a>
          {showAuthor && p.author ? (
            <a href={creatorPath(p.author.handle)} className="mt-2 flex min-h-[2rem] items-center gap-2 px-0.5 text-[13px] text-foreground/80 hover:text-foreground">
              <Avatar author={p.author} size={22} />
              <span className="truncate font-medium">{p.author.displayName}</span>
              {p.author.isVerified ? <Verified /> : null}
            </a>
          ) : p.title?.trim() ? (
            <p className="mt-1.5 truncate px-0.5 text-[13px] text-muted-foreground">{p.title}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function CreatorList({ creators }: { creators: readonly ShowcaseCreator[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {creators.map((c) => (
        <li key={c.handle}>
          <a href={creatorPath(c.handle)} className="flex min-h-[4.5rem] items-center gap-3 rounded-[20px] border border-frenz-line px-4 py-3 transition-colors hover:border-foreground/30">
            <Avatar author={c} size={44} />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-semibold">{c.displayName}</span>
                {c.isVerified ? <Verified /> : null}
              </span>
              <span className="block truncate text-[13px] text-muted-foreground">
                @{c.handle} · {compact(c.followers)} {c.followers === 1 ? "follower" : "followers"}
              </span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
