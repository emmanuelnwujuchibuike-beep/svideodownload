/**
 * A post's poll (the website's features/social/post-poll.tsx): each option's share, and the poll as it reads right
 * after your vote, before the server answers. No imports beyond a type, so it is tested on its own.
 */
import type { PostPoll } from "@frenzsave/sdk";

/** Whole-number shares that add up to 100 (largest remainder), or all 0 with no votes. */
export function pollPercents(poll: Pick<PostPoll, "options" | "totalVotes">): number[] {
  const total = poll.options.reduce((n, o) => n + Math.max(0, o.votesCount), 0);
  if (!total) return poll.options.map(() => 0);
  const raw = poll.options.map((o) => (Math.max(0, o.votesCount) * 100) / total);
  const out = raw.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] = (out[i] ?? 0) + 1;
    left -= 1;
  }
  return out;
}

/** The poll with your vote moved to `optionId` (one vote each: a second vote replaces the first). */
export function withPostVote(poll: PostPoll, optionId: string, isPublic: boolean): PostPoll {
  const was = poll.viewerVote?.optionId ?? null;
  if (was === optionId && poll.viewerVote?.isPublic === isPublic) return poll;
  return {
    ...poll,
    totalVotes: poll.totalVotes + (was ? 0 : 1),
    options: poll.options.map((o) => ({ ...o, votesCount: o.votesCount + (o.id === optionId ? (was === optionId ? 0 : 1) : 0) - (o.id === was && was !== optionId ? 1 : 0) })),
    viewerVote: { optionId, isPublic },
  };
}
