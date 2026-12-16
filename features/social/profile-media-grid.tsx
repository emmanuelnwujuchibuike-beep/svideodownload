"use client";

import { Heart, Images, Layers, MessageCircle, Pin, Play, Repeat2 } from "lucide-react";
import Link from "next/link";
import type React from "react";

import { PostCover } from "@/components/social/post-grid";
import { FeedVideo } from "@/features/media/feed-video";
import dynamic from "next/dynamic";

import { useProfileMediaViewer } from "@/features/social/use-profile-media-viewer";
import { useWarmReels } from "@/features/reels/warm-reels";
import type { PostCard } from "@/lib/social/posts";
import { cn, formatCompactNumber } from "@/lib/utils";

/*
  The REAL viewers — the same ones the feed and Explore open (owner, 2026-08-24:
  "I want all engagement should be on the screen like a reels without needing to
  click on open post"). Code-split: a profile visit that never opens media must
  not carry the reels engine.
*/
const ReelsFeed = dynamic(() => import("@/features/reels/reels-feed").then((m) => m.ReelsFeed), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[85] bg-black" aria-hidden />,
});
/** How many of a profile's top videos warm ahead of a tap. */
export const PROFILE_WARM_VIDEOS = 5;

const ImageViewer = dynamic(() => import("@/features/feed/image-viewer").then((m) => m.ImageViewer), { ssr: false });
const PostViewer = dynamic(() => import("@/features/feed/post-viewer").then((m) => m.PostViewer), {
  ssr: false,
  loading: () => <div className="fixed inset-0 z-[85] bg-black" aria-hidden />,
});

/**
 * Profile content grid — a high-class, Instagram/TikTok-style grid. Photos/posts
 * use a seamless square grid; reels use 9:16 tiles. Every tile is edge-to-edge
 * cover art (no casual bordered "card" chrome), with a hover overlay that reveals
 * likes + comments, an always-on view count, and a media-type badge. Videos play
 * in-profile (fullscreen player over the profile's videos); other tiles open the
 * post page.
 */
export function ProfileMediaGrid({
  posts,
  layout = "card",
  view = "grid",
  emptyText = "Nothing here yet.",
  emptyAction = null,
}: {
  posts: PostCard[];
  layout?: "reel" | "card";
  /** "grid" = seamless tile grid; "list" = X-style single-column full-size feed. */
  view?: "grid" | "list";
  emptyText?: string;
  /** Under the empty text — e.g. the owner's "Share your moment" plus button on their Posts (2026-12-10) */
  emptyAction?: React.ReactNode;
}) {
  /*
    🔴 EVERY media tile now opens the real viewer, not just videos. Photos used
    to navigate to /p/[id] — a full page load away from the profile — which is
    the other half of "too hard for users to engage". Videos opened a bespoke
    player with no engagement rail at all.

     (not a videos-only subset) is handed to the hook so swiping up/down
    moves through the grid in the order it is displayed, across photos AND
    videos, which is what "Every media should go to the next when slide down or
    up" asks for.
  */
  const viewer = useProfileMediaViewer(posts);
  /*
    The first 5 videos warm on the stream (owner 2026-12-16: "the first 5 videos on profile should warm up on stream
    model"): after the page has loaded, one at a time, top first — each one's item kept (memory + device) and its
    opening bytes fetched the way the player will (HLS manifest + first segment, or the MP4's first 2 MB).
  */
  useWarmReels(
    posts.filter((p) => p.mediaKind === "video" && !!p.mediaUrl).slice(0, PROFILE_WARM_VIDEOS).map((p) => p.id),
    { media: true },
  );

  if (posts.length === 0) {
    return (
      <div className="rounded-3xl border border-dashed border-border/70 bg-card/40 p-12 text-center text-sm text-muted-foreground">
        {emptyText}
        {emptyAction}
      </div>
    );
  }

  const isPlayable = (p: PostCard) => p.mediaKind === "video" && !!p.mediaUrl;

  /*
    One viewer mount for the whole grid. Which one opens depends on the TAPPED
    media: a video gets the reels experience (engagement rail, wow, comments,
    menu, clear-screen, vertical paging); photos and albums get the image
    viewer, which has its own engagement and swipe; anything else falls back to
    the post viewer rather than to a dead end.
  */
  const player = viewer.items ? (
    viewer.isVideo ? (
      <ReelsFeed collection initialItems={viewer.items} initialOffset={null} startId={viewer.startId ?? undefined} onClose={viewer.close} />
    ) : viewer.isImage ? (
      <ImageViewer item={viewer.items.find((i) => i.id === viewer.startId) ?? viewer.items[0]!} onClose={viewer.close} />
    ) : (
      <PostViewer item={viewer.items.find((i) => i.id === viewer.startId) ?? viewer.items[0]!} startWithComments={false} onClose={viewer.close} />
    )
  ) : null;

  // X-style list: one full-size item per row. Videos show a full-length,
  // play-in-place preview (like the feed); photos show full-size, all clearly
  // labelled Photo/Video.
  if (view === "list") {
    return (
      <>
        <div className="space-y-5 sm:space-y-6">
          {posts.map((p) => (
            <article
              key={p.id}
              className="group overflow-hidden rounded-3xl border border-border/60 bg-card shadow-soft transition hover:shadow-elevated"
            >
              {isPlayable(p) ? (
                <FeedVideo
                  src={p.mediaUrl}
                  poster={p.thumbnailUrl}
                  postId={p.id}
                  onExpand={() => void viewer.open(p)}
                  className="aspect-[4/5] w-full"
                />
              ) : (
                <Link href={`/p/${p.id}`} className="relative block aspect-[4/5] overflow-hidden bg-neutral-950">
                  <PostCover post={p} sizes="(max-width: 768px) 100vw, 640px" className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.02]" />
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold text-white">
                    <Images className="h-3 w-3" /> Photo
                  </span>
                </Link>
              )}
              <Link href={`/p/${p.id}`} className="block p-4">
                <ListMeta post={p} />
              </Link>
            </article>
          ))}
        </div>
        {player}
      </>
    );
  }

  // the design's profile grid (design/Profile.dc.html, 2026-10-18): portrait 3:4 tiles, square corners, 2 px apart
  const aspect = layout === "reel" ? "aspect-[9/16]" : "aspect-[3/4]";
  const cols =
    layout === "reel"
      ? "grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
      : "grid-cols-3 lg:grid-cols-4";

  return (
    <>
      {/* edge to edge on a phone — out past the page gutter, like the design */}
      <div className={cn("-mx-4 grid gap-0.5 sm:mx-0 sm:gap-1", cols)}>
        {posts.map((p) =>
          isPlayable(p) ? (
            <button
              key={p.id}
              type="button"
              onClick={() => void viewer.open(p)}
              className={cn("group relative block overflow-hidden bg-neutral-950 sm:rounded-lg text-left", aspect)}
            >
              <Tile post={p} />
            </button>
          ) : (
            <Link
              key={p.id}
              href={`/p/${p.id}`}
              onClick={(e) => {
                // Modified clicks navigate normally — only a plain tap opens the
                // in-place viewer (the same interception PostGrid uses).
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button === 1) return;
                e.preventDefault();
                void viewer.open(p);
              }}
              aria-busy={viewer.loadingId === p.id}
              className={cn("group relative block overflow-hidden bg-neutral-950 sm:rounded-lg", aspect)}
            >
              <Tile post={p} />
            </Link>
          ),
        )}
      </div>
      {player}
    </>
  );
}

/** The caption + stats strip shown under each X-style list item. */
function ListMeta({ post }: { post: PostCard }) {
  return (
    <>
      {post.repost ? (
        <div className="mb-1.5">
          <span className="inline-flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
            <Repeat2 className="h-3.5 w-3.5 text-emerald-500" /> Reposted
            {post.repost.pinned ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-1.5 py-0.5"><Pin className="h-3 w-3" /> Pinned</span>
            ) : null}
            {post.repost.edited ? <span className="text-muted-foreground/70">Edited</span> : null}
          </span>
          {post.repost.caption ? (
            <p className="mt-1 border-l-2 border-emerald-500/40 pl-2.5 text-[13px] leading-relaxed text-foreground/90">{post.repost.caption}</p>
          ) : null}
        </div>
      ) : null}
      {post.title ? <p className="line-clamp-2 text-sm font-semibold leading-snug">{post.title}</p> : null}
      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] font-medium text-muted-foreground", post.title && "mt-1.5")}>
        <span className="inline-flex items-center gap-1"><Play className="h-3.5 w-3.5 fill-current" /> {formatCompactNumber(post.viewsCount)}</span>
        <span className="inline-flex items-center gap-1"><Heart className="h-3.5 w-3.5" /> {formatCompactNumber(post.likesCount)}</span>
        <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> {formatCompactNumber(post.commentsCount)}</span>
        <span className="ml-auto">{new Date(post.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
      </div>
    </>
  );
}

function Tile({ post }: { post: PostCard }) {
  const isVideo = post.mediaKind === "video";
  const isImage = post.mediaKind === "image";
  return (
    <>
      <PostCover post={post} className="h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.05]" />

      {/* Type badge (top-right) — albums show the stacked-layers glyph + count */}
      <span className="absolute right-2 top-2 inline-flex items-center gap-1 text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)]">
        {post.albumCount && post.albumCount > 1 ? (
          <>
            <Layers className="h-[18px] w-[18px]" />
            <span className="text-[11px] font-bold">{post.albumCount}</span>
          </>
        ) : isVideo ? (
          <Play className="h-[18px] w-[18px] fill-white/95" />
        ) : isImage ? (
          <Images className="h-[18px] w-[18px]" />
        ) : null}
      </span>

      {/* Pinned repost badge (top-left, Reposts tab only) */}
      {post.repost?.pinned ? (
        <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-white">
          <Pin className="h-3 w-3" /> Pinned
        </span>
      ) : null}

      {/* Always-on bottom scrim + view count (TikTok style) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
      <span className="absolute bottom-1.5 left-2 inline-flex items-center gap-1 text-[11px] font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)]">
        <Play className="h-3 w-3 fill-white" /> {formatCompactNumber(post.viewsCount)}
      </span>

      {/* Hover reveal (desktop): likes + comments centered (Instagram style) */}
      <div className="absolute inset-0 flex items-center justify-center gap-5 bg-black/45 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
          <Heart className="h-4 w-4 fill-white" /> {formatCompactNumber(post.likesCount)}
        </span>
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
          <MessageCircle className="h-4 w-4 fill-white" /> {formatCompactNumber(post.commentsCount)}
        </span>
      </div>
    </>
  );
}
