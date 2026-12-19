import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { publishedPostsCount } from "@/lib/profile/hub-data";
import { friendshipState } from "@/lib/social/friends";
import { matureModeFor } from "@/lib/social/mature";
import { listUserPosts, type PostCard } from "@/lib/social/posts";
import { explainProfileMiss, getPublicProfile } from "@/lib/social/profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

function tile(p: PostCard) {
  return {
    id: p.id,
    mediaKind: p.mediaKind,
    thumbnailUrl: p.thumbnailUrl,
    mediaUrl: p.mediaUrl,
    albumCount: p.albumCount ?? 1,
    likesCount: p.likesCount,
    // a mature post (lib/social/mature.ts): `covered` — nothing of it was sent, the app draws its eye cover
    ...(p.mature ? { mature: true as const } : {}),
    ...(p.covered ? { covered: true as const } : {}),
  };
}

/**
 * GET /api/v1/app/people/[handle] — another member's profile for the native app (Gift, Message, Add friend live on
 * it). The website's own rules, through the website's own helpers (app/u/[handle]):
 *   · getPublicProfile returns nothing for a blocked, suspended or missing account → 404 with the reason the website
 *     shows (blocked / unavailable / missing), never which;
 *   · a private account the viewer can't see (`restricted`) gets the minimal card only — no bio, website or posts;
 *   · posts come from listUserPosts, filtered to what this viewer may see.
 * Signed out is allowed, as on the website. Web cookie or native Bearer.
 */
export async function GET(request: Request, ctx: { params: Promise<{ handle: string }> }) {
  const { handle } = await ctx.params;
  const user = await getSessionUser(request);
  const me = user?.id ?? null;
  try {
    const profile = await getPublicProfile(handle, me);
    if (!profile) {
      const reason = await explainProfileMiss(handle, me);
      return fail("not_found", reason === "blocked" ? "You can't see this profile." : reason === "unavailable" ? "This account isn't available." : "No one has this username.", { reason });
    }
    const hidden = profile.restricted || profile.viewerHasBlocked;
    const [friendship, postsTotal, posts] = await Promise.all([
      me && !profile.isOwner ? friendshipState(me, profile.id) : Promise.resolve(profile.isOwner ? ("self" as const) : ("none" as const)),
      hidden ? Promise.resolve(null) : publishedPostsCount(profile.id, profile.isOwner),
      hidden ? Promise.resolve([] as PostCard[]) : listUserPosts(profile.id, me, 24, matureModeFor(request)),
    ]);
    return noStore(
      ok({
        id: profile.id,
        handle: profile.handle,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        bannerUrl: profile.bannerUrl,
        isVerified: profile.isVerified,
        bio: hidden ? null : profile.bio,
        website: hidden ? null : profile.website,
        followersCount: profile.followersCount,
        followingCount: profile.followingCount,
        postsCount: postsTotal,
        restricted: profile.restricted,
        viewerHasBlocked: profile.viewerHasBlocked,
        isOwner: profile.isOwner,
        isFollowing: profile.isFollowing,
        friendship,
        posts: posts.map(tile),
      }),
    );
  } catch {
    return fail("upstream_error", "This profile couldn't load right now.");
  }
}
