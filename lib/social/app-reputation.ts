import "server-only";

import { viewableCollectionsCount } from "@/lib/social/collections";
import { friendsCount } from "@/lib/social/friends";
import { getPrivacySettings, getReputationBonus } from "@/lib/social/profile";
import { computeReputation } from "@/lib/social/reputation";

/** The reputation rank the app shows on a profile: the website's pill (app/u/[handle]), same signals, same formula. */
export interface AppReputation {
  score: number;
  rank: { key: string; name: string; from: string; to: string };
  /** The next rank and points to it — only for the owner's own profile. */
  nextRank?: { key: string; name: string } | null;
  toNext?: number;
}

/**
 * Reputation for the app, computed exactly as the website's profile page does (lib/social/reputation.ts — real signals,
 * no invented number). A visitor sees it only when the member leaves "show reputation" on (privacy, 0102); the owner
 * always sees their own. Fails open to null: a profile never fails to load over its rank.
 */
export async function appReputation(input: {
  profileId: string;
  createdAt: string | null | undefined;
  followersCount: number;
  isVerified: boolean;
  postsTotal: number;
  totals: { likes: number; comments: number; shares: number; saves: number; views: number } | null;
  viewerId: string | null;
  isFollowing: boolean;
  isOwner: boolean;
}): Promise<AppReputation | null> {
  try {
    const [privacy, friends, collections, bonus] = await Promise.all([
      input.isOwner ? Promise.resolve(null) : getPrivacySettings(input.profileId),
      friendsCount(input.profileId),
      viewableCollectionsCount(input.profileId, input.viewerId, input.isFollowing),
      getReputationBonus(input.profileId),
    ]);
    if (privacy && !privacy.show_reputation) return null;
    const created = input.createdAt ? new Date(input.createdAt).getTime() : NaN;
    const t = input.totals ?? { likes: 0, comments: 0, shares: 0, saves: 0, views: 0 };
    const r = computeReputation({
      accountAgeDays: Number.isFinite(created) ? Math.max(0, Math.floor((Date.now() - created) / 86_400_000)) : 0,
      posts: input.postsTotal,
      followers: input.followersCount,
      friends,
      engagementReceived: t.likes + t.comments + t.shares + t.saves,
      views: t.views,
      collections,
      verified: input.isVerified,
      bonus,
    });
    const rank = { key: r.rank.key, name: r.rank.name, from: r.rank.from, to: r.rank.to };
    if (!input.isOwner) return { score: r.score, rank };
    return { score: r.score, rank, nextRank: r.nextRank ? { key: r.nextRank.key, name: r.nextRank.name } : null, toNext: r.toNext };
  } catch {
    return null;
  }
}
