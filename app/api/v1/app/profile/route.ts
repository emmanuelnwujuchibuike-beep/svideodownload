import { getSessionUser } from "@/lib/api/authenticate";
import { corsPreflight } from "@/lib/api/cors";
import { noStore } from "@/lib/api/edge-cache";
import { fail, ok } from "@/lib/api/respond";
import { getActiveAiPlan } from "@/lib/ai/credits/subscription";
import { getUserPlan } from "@/lib/monetization/plan";
import { creatorTotals, publishedPostsCount } from "@/lib/profile/hub-data";
import { visibleLocation } from "@/lib/profile/location-server";
import { profileType } from "@/lib/profile/profile-types";
import { appReputation } from "@/lib/social/app-reputation";
import { matureModeFor } from "@/lib/social/mature";
import { listSavedPosts, listUserPosts, type PostCard } from "@/lib/social/posts";
import { getProfileExtras, getPublicProfile } from "@/lib/social/profile";
import { getProfileIdentity } from "@/lib/social/profile-platform";
import { getStreak } from "@/lib/streaks/engine";
import { appClientOf, appExclusive } from "@/lib/sub/app-offer";
import { subTabFor } from "@/lib/sub/profile";
import { streakContext } from "@/lib/streaks/request";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return corsPreflight();
}

/** The grid tile: only what a thumbnail grid draws. */
function tile(p: PostCard) {
  return {
    id: p.id,
    mediaKind: p.mediaKind,
    thumbnailUrl: p.thumbnailUrl,
    mediaUrl: p.mediaUrl,
    albumCount: p.albumCount ?? 1,
    likesCount: p.likesCount,
    // a write-up has no picture: its words are its cover (lib/sdk/text-cover.ts)
    ...(p.mediaKind === "text" ? { text: p.title } : {}),
    // a mature post (lib/social/mature.ts): `covered` — nothing of it was sent, the app draws its eye cover
    ...(p.mature ? { mature: true as const } : {}),
    ...(p.covered ? { covered: true as const } : {}),
  };
}

/** The daily streak the website's profile pill shows — null when streaks are off or can't be read (never invented). */
async function currentStreak(request: Request): Promise<number | null> {
  try {
    const ctx = await streakContext(request);
    if (!ctx.enabled) return null;
    return (await getStreak(ctx.identity)).currentStreak;
  } catch {
    return null;
  }
}

/**
 * GET /api/v1/app/profile — the signed-in member's OWN profile for the native app:
 * the same figures and fields the website's profile hero shows (app/u/[handle]),
 * read through the same helpers, plus the first page of their posts and saved posts.
 * Owner-only for now (another member's profile needs the privacy rules of
 * app/u/[handle] carried over first). Web cookie or native Bearer.
 */
export async function GET(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return fail("unauthorized", "Sign in to see your profile.");

  try {
    const { data: row } = await createAdminClient().from("profiles").select("handle").eq("id", user.id).maybeSingle();
    const handle = (row?.handle as string | null) ?? null;
    const profile = handle ? await getPublicProfile(handle, user.id) : null;
    if (!profile) return fail("not_found", "Pick a handle on frenzsave.com to finish your profile.");

    const [plan, aiPlan, postsTotal, totals, identity, location, posts, saved, streak, extras, sub] = await Promise.all([
      getUserPlan(profile.id),
      getActiveAiPlan(profile.id),
      publishedPostsCount(profile.id, true),
      creatorTotals(profile.id),
      getProfileIdentity(profile.id),
      visibleLocation(profile.id, { isSelf: true, viewerId: user.id }),
      listUserPosts(profile.id, user.id, 24, matureModeFor(request)),
      listSavedPosts(user.id, 24, { viewerId: user.id, matureMode: matureModeFor(request) }),
      currentStreak(request),
      getProfileExtras(profile.id),
      // the Exclusive tab: setup until it's live, then the creator's own settings (lib/sub/app-offer.ts)
      subTabFor(profile.id, profile.displayName, user.id, true),
    ]);
    const type = profileType(identity.type);
    // the owner always sees their own rank (the website's reputation rail), with the next rank
    const reputation = await appReputation({ profileId: profile.id, createdAt: profile.createdAt, followersCount: profile.followersCount, isVerified: profile.isVerified, postsTotal, totals, viewerId: user.id, isFollowing: false, isOwner: true });

    return noStore(
      ok({
        id: profile.id,
        handle: profile.handle,
        displayName: profile.displayName,
        bio: profile.bio,
        website: profile.website,
        avatarUrl: profile.avatarUrl,
        bannerUrl: profile.bannerUrl,
        isVerified: profile.isVerified,
        plan,
        aiPlan,
        // Only a declared type gets a label, like the website ("Personal" shows nothing).
        typeLabel: identity.type !== "personal" ? type.label : null,
        location,
        joinedAt: profile.createdAt,
        streak,
        reputation,
        exclusive: appExclusive(sub, appClientOf(request), true),
        // The editor's current values (Edit profile in the app): who sees the profile, status, mood, accent, type.
        visibility: profile.visibility,
        status: extras.status,
        mood: extras.mood,
        accent: extras.accent,
        profileType: identity.type,
        stats: { posts: postsTotal, followers: profile.followersCount, following: profile.followingCount, likes: totals.likes },
        posts: posts.map(tile),
        saved: saved.map(tile),
      }),
    );
  } catch {
    return fail("upstream_error", "Your profile couldn't load right now.");
  }
}
