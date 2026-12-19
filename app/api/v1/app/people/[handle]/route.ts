import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { creatorTotals, publishedPostsCount } from "@/lib/profile/hub-data";
import { friendshipState, mutualFriendsCount } from "@/lib/social/friends";
import { matureModeFor } from "@/lib/social/mature";
import { listUserPosts, type PostCard } from "@/lib/social/posts";
import { explainProfileMiss, getPublicProfile } from "@/lib/social/profile";
import { appClientOf, appExclusive } from "@/lib/sub/app-offer";
import { subTabFor } from "@/lib/sub/profile";
import { createAdminClient } from "@/lib/supabase/admin";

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

/** Does this profile follow the viewer back ("Follows you", like the website)? Fails closed to false. */
async function followsViewer(profileId: string, viewerId: string): Promise<boolean> {
  try {
    const { count } = await createAdminClient().from("follows").select("follower_id", { head: true, count: "exact" }).eq("follower_id", profileId).eq("following_id", viewerId);
    return (count ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * GET /api/v1/app/people/[handle] — another member's profile for the native app (Gift, Message, Add friend live on
 * it). The website's own rules, through the website's own helpers (app/u/[handle]):
 *   · getPublicProfile returns nothing for a blocked, suspended or missing account → 404 with the reason the website
 *     shows (blocked / unavailable / missing), never which;
 *   · a private account the viewer can't see (`restricted`) gets the minimal card only — no bio, website or posts;
 *   · posts come from listUserPosts, filtered to what this viewer may see.
 * Signed out is allowed, as on the website. Web cookie or native Bearer.
 * Also, like the website's visitor hero: Likes, "Follows you", mutual friends, when they joined, and the Exclusive
 * card (lib/sub/app-offer.ts — no price ever goes to the iPhone app).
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
    const viewer = !!me && !profile.isOwner;
    const [friendship, postsTotal, posts, totals, followsYou, mutualFriends, sub] = await Promise.all([
      viewer ? friendshipState(me!, profile.id) : Promise.resolve(profile.isOwner ? ("self" as const) : ("none" as const)),
      hidden ? Promise.resolve(null) : publishedPostsCount(profile.id, profile.isOwner),
      hidden ? Promise.resolve([] as PostCard[]) : listUserPosts(profile.id, me, 24, matureModeFor(request)),
      hidden ? Promise.resolve(null) : creatorTotals(profile.id).catch(() => null),
      viewer ? followsViewer(profile.id, me!) : Promise.resolve(false),
      viewer ? mutualFriendsCount(me!, profile.id).catch(() => 0) : Promise.resolve(0),
      hidden ? Promise.resolve(null) : subTabFor(profile.id, profile.displayName, me, profile.isOwner),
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
        likesCount: totals ? totals.likes : null,
        followsYou,
        mutualFriends,
        joinedAt: profile.createdAt ?? null,
        exclusive: appExclusive(sub, appClientOf(request), profile.isOwner),
      }),
    );
  } catch {
    return fail("upstream_error", "This profile couldn't load right now.");
  }
}
