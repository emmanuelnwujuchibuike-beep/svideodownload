import type { FriendUser } from "@frenzsave/sdk";

/** Friends whose name or @handle contains the query (case ignored). Pure, for tests. */
export function matchFriends<T extends { user: FriendUser }>(rows: T[], query: string): T[] {
  const q = query.trim().toLowerCase().replace(/^@/, "");
  if (!q) return rows;
  return rows.filter((r) => r.user.displayName.toLowerCase().includes(q) || r.user.handle.toLowerCase().includes(q));
}
