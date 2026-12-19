/**
 * The Trending ranking each member has already viewed, kept on the phone, so the next entry shows fresh videos instead
 * of the same ranking (trending-rotation.ts). Best effort: unreadable = unseen.
 */
import { deviceMap } from "@/lib/device-json";

const store = deviceMap("frenz-trending-seen.json", "frenz.trending.seen.v1");

export function seenRanking(member: string): Promise<string | null> {
  return store.get(member);
}

export function markRankingSeen(member: string, signature: string): Promise<void> {
  return store.set(member, signature);
}
