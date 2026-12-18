/**
 * Stories in the app (owner 2026-12-18): "When I share story it should show round ring just like in the website, and
 * when I click on the ring it plays the story, with the story viewer instant play, and next to prefetch so they never
 * load while watching. Users then use the Create button to post." Pure rules here (tested); the rail is
 * StoriesRail.tsx and the viewer app/story.tsx. The rings come from the website's GET /api/stories.
 */
import type { StoryRing } from "@frenzsave/sdk";

/** A picture stays this long (the website's story timer). A video plays to its end. */
export const STORY_IMAGE_MS = 5000;
/** How many stories past the one on screen are fetched before you reach them. */
export const STORY_PREFETCH_AHEAD = 3;

export type StorySpot = { ring: number; item: number };

/** Every story in the ring watched: the ring turns grey, like the website's. */
export function ringSeen(r: StoryRing): boolean {
  return r.stories.length > 0 && r.stories.every((s) => s.seen);
}

/** Your own ring (when you have a story up) first, then everyone else's, the unwatched ones first. */
export function orderRings(rings: StoryRing[], myId: string | null): { mine: StoryRing | null; others: StoryRing[] } {
  const live = rings.filter((r) => r.stories.length > 0);
  const mine = (myId && live.find((r) => r.userId === myId)) || null;
  const rest = live.filter((r) => r !== mine);
  return { mine, others: [...rest.filter((r) => !ringSeen(r)), ...rest.filter(ringSeen)] };
}

/** The rings in the order the rail shows them: the viewer walks through them in the same order. */
export function railQueue(rings: StoryRing[], myId: string | null): StoryRing[] {
  const { mine, others } = orderRings(rings, myId);
  return mine ? [mine, ...others] : others;
}

/** Where a ring opens: its first story you haven't watched, or its first. */
export function firstUnseen(r: StoryRing): number {
  const i = r.stories.findIndex((s) => !s.seen);
  return i < 0 ? 0 : i;
}

/** The story after (dir 1) or before (dir -1) this one, across rings; null past either end. */
export function step(rings: StoryRing[], at: StorySpot, dir: 1 | -1): StorySpot | null {
  const ring = rings[at.ring];
  if (!ring) return null;
  const item = at.item + dir;
  if (item >= 0 && item < ring.stories.length) return { ring: at.ring, item };
  const nextRing = at.ring + dir;
  const r = rings[nextRing];
  if (!r || r.stories.length === 0) return null;
  return { ring: nextRing, item: dir === 1 ? firstUnseen(r) : r.stories.length - 1 };
}

/** The next `n` stories after this one: fetched (pictures) or loaded into players (videos) ahead of time. */
export function ahead(rings: StoryRing[], at: StorySpot, n = STORY_PREFETCH_AHEAD): StorySpot[] {
  const out: StorySpot[] = [];
  let cur: StorySpot | null = at;
  while (out.length < n && cur) {
    cur = step(rings, cur, 1);
    if (cur) out.push(cur);
  }
  return out;
}

/** A story watched (the server recorded the view): its ring updates at once, without a refetch. */
export function withSeen(rings: StoryRing[], storyId: string): StoryRing[] {
  return rings.map((r) => (r.stories.some((s) => s.id === storyId && !s.seen) ? { ...r, stories: r.stories.map((s) => (s.id === storyId ? { ...s, seen: true } : s)) } : r));
}

/** "2h" — how long ago a story went up. */
export function storyAge(createdAt: string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60_000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}
