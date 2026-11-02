import { Plus, TrendingUp, UserRound } from "lucide-react";

import { PendingLink } from "@/features/frenz-ui/pending";
import { FollowPill } from "@/features/search/follow-pill";
import { Avatar } from "@/features/search/media";
import { NameLine, TREND_CHIP } from "@/features/search/search-primitives";
import { SearchAction } from "@/features/search/tag-chip";
import { WarmReels } from "@/features/reels/warm-reels-mount";
import { VideoTile } from "@/features/search/video-tile";
import type { DiscoverVideo, SearchDiscover } from "@/lib/social/discover";
import { profilePath } from "@/lib/social/profile-url";
import type { SuggestedCreator } from "@/lib/social/suggest";
import { formatCompactNumber } from "@/lib/utils";

/**
 * Discover (design/Frenz-Search-Discover-design.zip → Discover.dc.html, 2026-10-26): the creator circles,
 * Trending searches (the Trending now card was removed 2026-11-02), Creators to follow and Explore videos. Used by
 * /search before anything is typed, and by /explore (the owner: "use same design for the explore page too").
 *
 * ── 🔴 EVERY SECTION HERE IS A SERVER COMPONENT ───────────────────────────
 * This is the whole first screen and it ships as HTML. The only client leaves are the Follow button, the
 * image wrappers that need `onError`, the pending links, and the controls that run a search in place
 * (`SearchAction`, which falls back to a plain link to /search where no search page is above it — /explore).
 *
 * Real data only: tags, post counts, followers and view counts come from the existing reads in
 * lib/social/discover.ts. The design's "Business · 2.5K" line is "2.5K followers" — creators carry no
 * profile type here, and a guessed one would be a fabricated label.
 */

const H2 = "font-heading text-[19px] font-bold tracking-[-0.4px]";
const SEE_ALL = "flex h-11 items-center px-1 text-[14px] font-bold text-frenz-blue";

function Heading({ id, title, href }: { id: string; title: string; href?: string }) {
  return (
    <div className="flex items-center justify-between px-1 pb-2.5 pt-[26px]">
      <h2 id={id} className={H2}>
        {title}
      </h2>
      {href ? (
        <PendingLink href={href} prefetch={false} className={SEE_ALL} spinnerSize={14}>
          See all
        </PendingLink>
      ) : null}
    </div>
  );
}

export function DiscoverSections({
  discover,
  canFollow,
  videosHref = "/explore",
  showVideos = true,
}: {
  discover: SearchDiscover;
  canFollow: boolean;
  /** Explore videos → "See all". /explore points it at /reels (it IS the explore page). */
  videosHref?: string;
  /** /explore draws its own filtered grid in this place, so it leaves this one out. */
  showVideos?: boolean;
}) {
  return (
    <div>
      {/* Trending now (the glass card of ranked hashtags) is removed (owner, 2026-11-02: "remove this card from the
          discovery page"); every trending tag is a one-tap chip under Trending searches instead — none is lost. */}
      <TrendingSearches terms={discover.tags.map((t) => `#${t.tag}`)} />
      <CreatorsToFollow creators={discover.creators} canFollow={canFollow} />
      {showVideos ? <ExploreVideos videos={discover.videos} href={videosHref} /> : null}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   The circles — Your story, then the people worth meeting (each opens their profile).
   ──────────────────────────────────────────────────────────────────────── */

export function DiscoveryRow({
  creators,
  viewerHandle,
  loginNext = "/search",
}: {
  creators: SuggestedCreator[];
  /** The signed-in viewer's @handle, for the "Your story" circle. Null = guest. */
  viewerHandle: string | null;
  loginNext?: string;
}) {
  if (creators.length === 0 && !viewerHandle) return null;
  return (
    <nav aria-label="Discover creators" className="srch-rail -mx-4 scroll-px-4 gap-3 px-4 pb-1 pt-1">
      <Circle href={viewerHandle ? profilePath(viewerHandle) : `/login?next=${loginNext}`} label="Your story" badge>
        <span className="flex h-full w-full items-center justify-center rounded-full bg-frenz-fill text-frenz-muted">
          <UserRound className="h-7 w-7" aria-hidden />
        </span>
      </Circle>
      {creators.map((c) => (
        <Circle key={c.id} href={profilePath(c.handle)} label={c.handle} verified={c.isVerified}>
          <Avatar src={c.avatarUrl} size={56} />
        </Circle>
      ))}
    </nav>
  );
}

/** A static gradient ring, a white gap, the face. No conic sweep, no animated border. */
function Circle({ href, label, badge = false, verified = false, children }: { href: string; label: string; badge?: boolean; verified?: boolean; children: React.ReactNode }) {
  return (
    <PendingLink href={href} prefetch={false} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5" inner="flex w-full flex-col items-center gap-1.5">
      <span className="relative flex h-[66px] w-[66px] items-center justify-center rounded-full bg-frenz-gradient p-[2.5px]">
        <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-frenz-card p-[2px]">{children}</span>
        {badge ? (
          <span className="absolute -bottom-0.5 -right-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border-[2.5px] border-frenz-card bg-frenz-ink text-white">
            <Plus className="h-3 w-3" strokeWidth={3} aria-hidden />
          </span>
        ) : null}
      </span>
      <NameLine name={label} verified={verified} className="max-w-full justify-center text-[12.5px] font-semibold text-frenz-ink" tickClassName="h-3 w-3" />
    </PendingLink>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Trending searches — one-tap chips, every trending tag
   ──────────────────────────────────────────────────────────────────────── */


function TrendingSearches({ terms }: { terms: string[] }) {
  if (terms.length === 0) return null;
  return (
    <section aria-labelledby="discover-searches">
      <Heading id="discover-searches" title="Trending searches" />
      <div className="flex flex-wrap gap-2">
        {terms.map((t) => (
          <SearchAction key={t} term={t} type="hashtag" ariaLabel={`Search ${t}`} className={TREND_CHIP}>
            <TrendingUp className="h-4 w-4 text-frenz-violet" strokeWidth={2.4} aria-hidden />
            {t}
          </SearchAction>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Creators to follow
   ──────────────────────────────────────────────────────────────────────── */

function CreatorsToFollow({ creators, canFollow }: { creators: SuggestedCreator[]; canFollow: boolean }) {
  if (creators.length === 0) return null;
  return (
    <section aria-labelledby="discover-creators">
      <Heading id="discover-creators" title="Creators to follow" href="/friends/discover" />
      <div className="srch-rail -mx-4 scroll-px-4 gap-2.5 px-4 pb-1">
        {creators.slice(0, 10).map((c) => (
          <article key={c.id} className="flex w-[168px] shrink-0 flex-col items-center rounded-[24px] border border-frenz-line bg-frenz-card px-3.5 pb-3.5 pt-4 text-center">
            <PendingLink href={profilePath(c.handle)} prefetch={false} className="flex w-full flex-col items-center rounded-2xl" inner="flex w-full flex-col items-center">
              <span className="flex h-[80px] w-[80px] items-center justify-center rounded-full bg-frenz-gradient p-[2.5px]">
                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-frenz-card p-[2px]">
                  <Avatar src={c.avatarUrl} size={71} />
                </span>
              </span>
              <NameLine name={c.displayName} verified={c.isVerified} className="mt-2.5 max-w-full justify-center font-heading text-[16px] font-bold" />
              <span className="mt-0.5 block text-[13px] text-frenz-muted">{formatCompactNumber(c.followersCount)} followers</span>
            </PendingLink>
            <FollowPill targetId={c.id} initialFollowing={c.isFollowing} canFollow={canFollow} displayName={c.displayName} className="mt-3 w-full" />
          </article>
        ))}
      </div>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Explore videos — a 3-column grid of covers. Nothing autoplays.
   ──────────────────────────────────────────────────────────────────────── */

function ExploreVideos({ videos, href }: { videos: DiscoverVideo[]; href: string }) {
  if (videos.length === 0) return null;
  return (
    <section aria-labelledby="discover-videos">
      <Heading id="discover-videos" title="Explore videos" href={href} />
      {/* each tile opens instantly: its data is made ready one at a time after the page has loaded (warm-reels.ts) */}
      <WarmReels ids={videos.filter((v) => v.mediaKind === "video").map((v) => v.id)} />
      <ul className="grid grid-cols-3 gap-2">
        {videos.slice(0, 9).map((v) => (
          <li key={v.id}>
            <VideoTile video={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}
