/**
 * Trending on Frenz, refreshed on every entry (owner 2026-12-19): "Trending on Frenz should refresh every entry, so
 * users don't see one trending. After showing the ranking and a user viewed it, it will refresh and show other users
 * that are not their friends or follower — it will show random videos in those slots, and the big #1 grid card goes
 * away leaving other grid cards still there."
 *
 *   - A ranking the member hasn't seen yet: shown as ranked (the big #1 card, then #2, #3 … in the grid).
 *   - Every later entry while the ranking is the same: no #1 card, no ranks — the grid's slots hold random videos
 *     from people outside the member's circle (not friends, not people they follow, not their followers; the
 *     server's circle=new), picked afresh each entry. A new ranking is shown ranked again, once.
 * Pure; the hook below keeps the "seen" ranking per member on the phone.
 */
import type { DiscoverVideo } from "./discover";

export type TrendingView = { mode: "ranking"; featured: DiscoverVideo | null; trending: DiscoverVideo[] } | { mode: "fresh"; featured: null; trending: DiscoverVideo[] };

/** Which ranking this is: the ranked videos' ids in order. */
export function rankingSignature(featured: Pick<DiscoverVideo, "id"> | null, trending: Pick<DiscoverVideo, "id">[]): string {
  return [featured?.id, ...trending.map((v) => v.id)].filter(Boolean).join(",");
}

/** A fair shuffle (Fisher–Yates) with an injectable random, so tests are exact. */
export function shuffled<T>(list: readonly T[], rand: () => number = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/**
 * What Trending shows on this entry. `seen` = the ranking the member already viewed. `pool` = videos from people
 * outside their circle. Fresh slots: as many as the ranked grid had (at least 2), random from the pool, topped up with
 * the ranked grid's own videos (unranked) when the pool is short. Nothing is invented.
 */
export function trendingFor(
  ranking: { featured: DiscoverVideo | null; trending: DiscoverVideo[] },
  seen: string | null,
  pool: DiscoverVideo[],
  rand: () => number = Math.random,
): TrendingView {
  const sig = rankingSignature(ranking.featured, ranking.trending);
  if (!sig || sig !== seen) return { mode: "ranking", featured: ranking.featured, trending: ranking.trending };
  const slots = Math.max(2, ranking.trending.length);
  const ranked = new Set([ranking.featured?.id, ...ranking.trending.map((v) => v.id)]);
  const picks = shuffled(
    pool.filter((v, i, all) => !ranked.has(v.id) && all.findIndex((x) => x.id === v.id) === i),
    rand,
  ).slice(0, slots);
  const topUp = shuffled(ranking.trending, rand).slice(0, Math.max(0, slots - picks.length));
  const trending = [...picks, ...topUp];
  // an odd count leaves a lone card; the grid draws pairs
  return { mode: "fresh", featured: null, trending: trending.length % 2 ? trending.slice(0, -1) : trending };
}
