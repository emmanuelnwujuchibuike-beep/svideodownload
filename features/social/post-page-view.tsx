import { createHash } from "node:crypto";

import {
  CalendarDays,
  Download,
  Eye,
} from "lucide-react";
import { VerifiedTick } from "@/components/badges/identity-badges";
// Aliased — callers export the reserved route-segment config
// `export const dynamic = "force-dynamic"`, which would otherwise collide
// with next/dynamic's default export name.
import nextDynamic from "next/dynamic";
import Link from "next/link";
import { headers } from "next/headers";
import { after } from "next/server";

import { DiamondCrownBadge } from "@/components/badges/diamond-crown-badge";
import { jsonLd } from "@/lib/seo/json-ld";
import { streamThumbnailUrl } from "@/lib/media/stream";
import { SITE_URL } from "@/lib/site";
import { SiteHeader } from "@/components/layout/site-header";
import { RichText } from "@/components/social/rich-text";
import { PostEditButton } from "@/features/social/post-edit-button";
import { Comments } from "@/features/social/comments";
import { FollowButton } from "@/features/social/follow-button";
import { PostDeleteButton } from "@/features/social/post-delete-button";
import { PostDownloadButton } from "@/features/social/post-download-button";
import { PostEngagement } from "@/features/social/post-engagement";
import { ReportButton } from "@/features/social/report-button";
import { getUserPlan } from "@/lib/monetization/plan";
import { canComment, getViewerReactions, listComments } from "@/lib/social/engagement";
import { getPoll } from "@/lib/social/polls";
import { PostMedia } from "@/features/social/post-media";
import { PostRouteViewer } from "@/features/social/post-route-viewer";
import type { DownloadRecord } from "@/types";

// Code-split (this is a Server Component, so no `ssr: false` — these still
// render into the initial HTML for SEO/no-JS, but their hydration code
// becomes its own chunk instead of shipping in every visitor's initial JS).
// PostGrid ("related posts") is below the fold on every visit; PostPoll/
// PollCreator only ever render for the minority of posts that carry a poll.
const PostGrid = nextDynamic(() => import("@/components/social/post-grid").then((m) => m.PostGrid));
const PostPoll = nextDynamic(() => import("@/features/social/post-poll").then((m) => m.PostPoll));
const PollCreator = nextDynamic(() => import("@/features/social/post-poll").then((m) => m.PollCreator));
import type { FeedItem } from "@/lib/social/home-feed";
import { getPostMediaItems, recordPostView, relatedPosts, type PublicPost } from "@/lib/social/posts";
import { viewGeo } from "@/lib/social/view-geo";
import { formatCompactNumber } from "@/lib/utils";
import { profilePath } from "@/lib/social/profile-url";

const COMMENT_GATE_MSG: Record<string, string> = {
  off: "Comments are turned off for this post.",
  followers: "Only the creator's followers can comment.",
  blocked: "You can't comment here.",
  unavailable: "Comments are unavailable.",
};

// moved to lib/social/post-metadata.ts (2026-10-17) — re-exported so every caller keeps working
export { postPageMetadata } from "@/lib/social/post-metadata";

/**
 * The full post page — media, engagement, creator card, poll, comments,
 * related posts, structured data. Shared by app/p/[id]/page.tsx (the
 * permanent id-based URL, source of truth when a post has no slug yet) and
 * app/[category]/[year]/[month]/[slug]/page.tsx (the SEO canonical once one
 * exists) so both render identically and only ever differ in which URL they
 * declare as canonical.
 */
export async function PostPageView({
  post,
  me,
  canonicalPath,
}: {
  post: PublicPost;
  me: string | null;
  canonicalPath: string;
}) {
  // Deduped view (per viewer|ip per day) — fire and forget. Don't count the
  // owner viewing their own post.
  if (!post.isOwner) {
    const h = await headers();
    const ipHash = createHash("sha256")
      .update(((h.get("x-forwarded-for") ?? "").split(",")[0] || "anon").trim())
      .digest("hex");
    const geo = viewGeo(h);
    after(() => recordPostView(post.id, me, ipHash, "post_page", geo));
  }

  const albumMedia = await getPostMediaItems(post.id);

  const isVideo = post.media_kind !== "image";

  /*
    A thumbnail is REQUIRED for a VideoObject.

    Google Search Console flagged "No thumbnail URL provided": the old markup
    only emitted `thumbnailUrl` when `post.thumbnail_url` was set, so any video
    whose poster had not been backfilled produced an invalid VideoObject and was
    dropped from video indexing. A representative image is acceptable to Google,
    so this falls back rather than omitting the field:

      1. the stored poster, when present;
      2. the Cloudflare Stream auto-thumbnail, derivable from `stream_uid` for
         any video we transcoded even if the poster column is null;
      3. the site's own OG card as a last resort, so the field is never empty.

    Absolute URLs throughout — structured data is read by a crawler with no page
    context, and a relative thumbnail is treated as missing.
  */
  const streamThumb = post.stream_uid ? streamThumbnailUrl(post.stream_uid) : null;
  const thumbnailUrl =
    post.thumbnail_url || streamThumb || `${SITE_URL}/opengraph-image`;

  const canonicalUrl = `${SITE_URL}${canonicalPath}`;

  const mediaLd = isVideo
    ? {
        "@type": "VideoObject",
        name: post.title,
        ...(post.description ? { description: post.description } : {}),
        // Always present now — the whole point of the fallback chain above.
        thumbnailUrl,
        uploadDate: post.created_at,
        // `contentUrl` is what Google fetches to index the actual video; without
        // it a VideoObject is decorative. `embedUrl` is the page it plays on.
        ...(post.media_url ? { contentUrl: post.media_url } : {}),
        embedUrl: canonicalUrl,
        ...(post.duration_sec
          ? { duration: `PT${Math.max(1, Math.round(post.duration_sec))}S` }
          : {}),
        interactionStatistic: {
          "@type": "InteractionCounter",
          interactionType: "https://schema.org/WatchAction",
          userInteractionCount: post.views_count,
        },
      }
    : {
        "@type": "ImageObject",
        name: post.title,
        ...(post.description ? { description: post.description } : {}),
        contentUrl: post.media_url || thumbnailUrl,
        uploadDate: post.created_at,
      };

  /*
    NewsArticle — ONLY for category="news" posts carrying a genuinely
    substantial description. A one-line caption on a reposted clip is a
    VideoObject/ImageObject, not a news article; marking every "news"-tagged
    post as NewsArticle would be exactly the overclaim Google's own structured
    data guidelines (and this project's no-fabrication rule) warn against. All
    fields below are real, already-loaded values — no invented author, no
    invented dateModified (there's no updated_at column, so it's honestly the
    same as datePublished rather than a fabricated "last updated" date).
  */
  const isSubstantialNews = post.category === "news" && (post.description?.length ?? 0) >= 150;
  const newsLd = isSubstantialNews
    ? {
        "@type": "NewsArticle",
        headline: post.title,
        description: post.description,
        image: [thumbnailUrl],
        datePublished: post.created_at,
        dateModified: post.created_at,
        author: { "@type": "Person", name: post.source_author || post.publisher.displayName },
        publisher: {
          "@type": "Organization",
          name: "Frenzsave",
          logo: { "@type": "ImageObject", url: `${SITE_URL}/icon.png` },
        },
        mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
      }
    : null;

  const ld = {
    "@context": "https://schema.org",
    "@graph": newsLd ? [mediaLd, newsLd] : [mediaLd],
  };

  /*
    ── 🔴 NO POST PAGE FOR A PICTURE OR A VIDEO (owner, 2026-11-05) ─────────────────────────────────────────────────
    "delete this page and route to this page should open a viewer like history and doesn't go to the safe area and the
    bottom should be comment sheet". A media post's address now opens the History viewer (post-route-viewer.tsx): the
    picture inside the safe area, the poster's avatar on the left, the comment bar and its sheet at the bottom. The
    structured data, the title and the caption stay in the document (the caption visually hidden, readable by screen
    readers and search engines), so the address keeps its preview and its search listing. A TEXT post has nothing to
    show in a viewer and keeps the page below.
  */
  if (post.media_kind === "image" || post.media_kind === "video") {
    const publisher = { id: post.publisher.id, handle: post.publisher.handle, displayName: post.publisher.displayName, avatarUrl: post.publisher.avatarUrl };
    const items = albumMedia.length > 1 ? albumMedia : post.media_url ? [{ url: post.media_url, kind: post.media_kind, thumbnailUrl: post.thumbnail_url }] : [];
    const records: DownloadRecord[] = items.map((m, i) => ({
      id: `post-${post.id}-${i}`,
      url: m.url,
      directUrl: m.url,
      platform: "generic",
      platformName: "Frenz",
      title: post.title,
      thumbnail: m.thumbnailUrl ?? (m.kind === "image" ? m.url : post.thumbnail_url),
      formatId: "frenz-post",
      kind: m.kind,
      qualityLabel: "",
      createdAt: new Date(post.created_at).getTime(),
      favorite: false,
      post: { id: post.id, publisher, commentsCount: post.comments_count },
    }));
    const first = items[0];
    const cover = first ? (first.kind === "image" ? first.url : (first.thumbnailUrl ?? post.thumbnail_url)) : post.thumbnail_url;
    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
        <h1 className="sr-only">{post.title}</h1>
        {post.description ? <p className="sr-only">{post.description}</p> : null}
        <PostRouteViewer records={records} cover={cover} closeHref={profilePath(post.publisher.handle)} />
      </>
    );
  }

  // the text post's page — everything below is read only for it
  const [plan, related, reactions, comments, gate, poll] = await Promise.all([
    getUserPlan(post.publisher_id),
    relatedPosts(post),
    getViewerReactions(post.id, me),
    listComments(post.id, post.publisher_id, me),
    me ? canComment(post.id, me) : Promise.resolve(null),
    getPoll(post.id, me),
  ]);
  const commentDisabled =
    gate && !gate.ok ? (COMMENT_GATE_MSG[gate.reason] ?? "Comments are unavailable.") : null;

  // A rich media item so the hero can play inline + open a full reel-quality viewer.
  const mediaItem: FeedItem = {
    id: post.id,
    title: post.title,
    description: post.description,
    platform: post.platform,
    mediaKind: post.media_kind,
    thumbnailUrl: post.thumbnail_url,
    sourceUrl: post.source_url,
    mediaUrl: post.media_url,
    streamUid: post.stream_uid,
    category: post.category,
    durationSec: post.duration_sec,
    viewsCount: post.views_count,
    likesCount: post.likes_count,
    commentsCount: post.comments_count,
    sharesCount: post.shares_count,
    savesCount: post.saves_count,
    downloadsCount: post.downloads_count,
    createdAt: post.created_at,
    publisher: {
      id: post.publisher.id,
      handle: post.publisher.handle,
      displayName: post.publisher.displayName,
      avatarUrl: post.publisher.avatarUrl,
      isVerified: post.publisher.isVerified,
      plan,
    },
    viewerLiked: reactions.liked,
    viewerSaved: reactions.saved,
    isFollowing: post.publisher.isFollowing,
    isOwner: post.isOwner,
    hasPoll: false, // the post page renders the poll separately, above comments
    // Albums: the ordered items so the hero renders the full carousel — not
    // just the cover (pre-migration-0032 this is [] and nothing changes).
    ...(albumMedia.length > 1 ? { mediaItems: albumMedia } : {}),
  };


  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <SiteHeader social />
      {/* Clears the header precisely: on mobile the header is just the safe-area
          strip (so safe-top + a small gap); at lg+ the full h-16 bar is back. */}
      <main className="container max-w-3xl pb-24 pt-[calc(var(--frenz-safe-top)+1.25rem)] lg:pt-24">
        {post.status !== "published" ? (
          <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-600 dark:text-amber-400">
            This post is <strong>{post.status.replace("_", " ")}</strong> and isn&apos;t publicly visible.
          </div>
        ) : null}

        {/* Hero media — plays inline + opens a full reel-quality viewer */}
        <PostMedia item={mediaItem} />

        {/* Title + meta */}
        <div className="mt-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-[-0.02em] sm:text-2xl">{post.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {post.source_author ? <span>by {post.source_author}</span> : null}
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4" />
                {new Date(post.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </span>
              {post.category ? (
                <Link href={`/${post.category}`} className="rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-foreground transition hover:bg-secondary/70">
                  #{post.category}
                </Link>
              ) : null}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {/* No Download on a text post — there is no file, and its
                `source_url` is the synthesised `frenz:text:` URI (migration
                0128), which the download pipeline would try and fail to
                resolve. A button that can only ever error is worse than no
                button. */}
            {post.media_kind !== "text" ? (
              <PostDownloadButton postId={post.id} mediaKind={post.media_kind} isOwner={post.isOwner} />
            ) : null}
            {post.isOwner ? (
              <>
                <PostEditButton
                  postId={post.id}
                  initialTitle={post.title}
                  initialDescription={post.description}
                  initialCategory={post.category}
                  initialVisibility={post.visibility}
                />
                <PostDeleteButton postId={post.id} redirectTo={`${profilePath(post.publisher.handle)}`} />
              </>
            ) : (
              <ReportButton targetType="post" targetId={post.id} />
            )}
          </div>
        </div>

        {post.description ? (
          <p className="mt-4 leading-relaxed text-muted-foreground">
            <RichText text={post.description} />
          </p>
        ) : null}

        {/* Engagement + reach — one premium glass panel */}
        <div className="mt-6 rounded-3xl border border-border/60 bg-gradient-to-b from-card/80 to-card/40 p-4 shadow-soft ring-1 ring-inset ring-white/5 sm:p-5">
          <PostEngagement
            postId={post.id}
            loggedIn={!!me}
            initial={{
              liked: reactions.liked,
              saved: reactions.saved,
              likes: post.likes_count,
              saves: post.saves_count,
              shares: post.shares_count,
              comments: post.comments_count,
            }}
          />
          <div className="mt-4 flex items-center gap-2 border-t border-border/50 pt-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/60 px-3 py-1.5 text-xs font-semibold text-muted-foreground">
              <Eye className="h-3.5 w-3.5 text-sky-500" /> {formatCompactNumber(post.views_count)} views
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-secondary/60 px-3 py-1.5 text-xs font-semibold text-muted-foreground">
              <Download className="h-3.5 w-3.5 text-violet-500" /> {formatCompactNumber(post.downloads_count)} downloads
            </span>
          </div>
        </div>

        {/* Creator */}
        <div className="mt-6 flex items-center gap-3 rounded-3xl border border-border/60 bg-gradient-to-br from-card to-card/50 p-4 shadow-soft ring-1 ring-inset ring-white/5 transition-shadow hover:shadow-md">
          <Link href={`${profilePath(post.publisher.handle)}`} className="shrink-0" prefetch>
            {post.publisher.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={post.publisher.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-violet-500/30 ring-offset-2 ring-offset-card" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-lg font-bold text-white ring-2 ring-violet-500/30 ring-offset-2 ring-offset-card">
                {post.publisher.displayName.charAt(0).toUpperCase()}
              </span>
            )}
          </Link>
          <Link href={`${profilePath(post.publisher.handle)}`} className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-semibold">{post.publisher.displayName}</span>
              {post.publisher.isVerified ? <VerifiedTick className="h-4 w-4 shrink-0" /> : null}
              <DiamondCrownBadge plan={plan} size="xs" />
            </span>
            <span className="block truncate text-sm text-muted-foreground">@{post.publisher.handle}</span>
          </Link>
          {post.isOwner ? null : <FollowButton targetId={post.publisher.id} initialFollowing={post.publisher.isFollowing} canFollow={!!me} source="feed" />}
        </div>

        {/* Poll (vote) — render if one exists; otherwise let the owner add one */}
        {poll ? <PostPoll initial={poll} loggedIn={!!me} /> : post.isOwner ? <PollCreator postId={post.id} /> : null}

        {/* Comments */}
        <Comments
          postId={post.id}
          comments={comments}
          loggedIn={!!me}
          canComment={!!gate?.ok}
          disabledReason={commentDisabled}
          count={post.comments_count}
        />

        {/* Related */}
        {related.length > 0 ? (
          <section className="mt-10">
            <h2 className="mb-3 text-lg font-semibold tracking-[-0.02em]">Related downloads</h2>
            <PostGrid posts={related} />
          </section>
        ) : null}
      </main>
    </>
  );
}
