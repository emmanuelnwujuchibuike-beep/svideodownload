/**
 * Stories in the app (owner 2026-12-18): "When I share story it should show round ring just like in the website, and
 * when I click on the ring it plays the story, with the story viewer instant play, and next to prefetch so they never
 * load while watching. Users then use the Create button to post." Pure rules here (tested); the rail is
 * StoriesRail.tsx and the viewer app/story.tsx. The rings come from the website's GET /api/stories.
 */
import type { StoryRing, StoryRingItem, StoryViewers } from "@frenzsave/sdk";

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

/* ── The viewer's foot, as on the website (features/app-shell/dashboard/story-viewer.tsx) ── */

/** A reply's longest length (the website's reply route takes 500). */
export const REPLY_MAX = 500;

/** The website's quick reactions: the label the viewer sees, the emoji the author receives. No sparkle glyph (owner rule). */
export const QUICK_REACTIONS = [
  { label: "Love it", emoji: "😍", icon: "heart-outline" },
  { label: "Fire", emoji: "🔥", icon: "flame-outline" },
  { label: "Wow", emoji: "😮", icon: "happy-outline" },
] as const;

/** Replies are on unless the author turned them off (an older server omits the field: on, its default). */
export function repliesOpen(item: Pick<StoryRingItem, "allowReplies">): boolean {
  return item.allowReplies !== false;
}

/** One emoji and nothing else: sent as a reaction the author can count, and it plays the rise (lib/social/single-emoji.ts). */
export function isSingleEmoji(text: string): boolean {
  const t = text.trim();
  if (!t || t.length > 24) return false;
  if (!/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0F\u20E3]+$/u.test(t)) return false;
  // one pictograph at most (a ZWJ sequence still passes: its parts are joined)
  return (t.match(/\p{Extended_Pictographic}/gu) ?? []).length - (t.match(/\u200D/g) ?? []).length <= 1;
}

/** "Ada, Tunde and 12 others" — the line under your story's viewer count. Real names and the real total only. */
export function viewersLine(data: Pick<StoryViewers, "viewers" | "totals">): string {
  const names = data.viewers.slice(0, 2).map((v) => (v.displayName ?? v.handle ?? "Someone").split(" ")[0]!);
  const total = data.totals.viewers;
  if (total === 0 || names.length === 0) return "No viewers yet";
  const others = total - names.length;
  if (others <= 0) return names.join(" and ");
  return `${names.join(", ")} and ${others.toLocaleString()} ${others === 1 ? "other" : "others"}`;
}

/** "12 viewers" / "1 viewer". */
export function viewersCount(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? "viewer" : "viewers"}`;
}

/** A story you deleted leaves every ring at once (a ring with nothing left is dropped). */
export function withoutStory(rings: StoryRing[], storyId: string): StoryRing[] {
  return rings.map((r) => (r.stories.some((s) => s.id === storyId) ? { ...r, stories: r.stories.filter((s) => s.id !== storyId) } : r)).filter((r) => r.stories.length > 0);
}

/** The first name the reply box speaks to: "Reply to Ada…". */
export function replyName(ring: Pick<StoryRing, "displayName" | "handle">): string {
  return (ring.displayName || ring.handle || "them").split(" ")[0]!;
}
