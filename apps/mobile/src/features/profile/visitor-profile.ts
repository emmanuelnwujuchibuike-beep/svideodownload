/**
 * Someone else's profile in the app, after the website's visitor hero (app/u/[handle]/page.tsx): the relationship
 * chips (Identity Presence — real signals only), when they joined, and the tabs. Pure rules, tested.
 */
import type { FriendshipState, PersonProfile } from "@frenzsave/sdk";

export type VisitorTab = "posts" | "reels" | "exclusive";

/** Posts and Reels always; Exclusive only when the server sent a card (a live creator — never their settings). */
export function visitorTabs(p: Pick<PersonProfile, "exclusive">): { key: VisitorTab; label: string }[] {
  const out: { key: VisitorTab; label: string }[] = [
    { key: "posts", label: "Posts" },
    { key: "reels", label: "Reels" },
  ];
  if (p.exclusive) out.push({ key: "exclusive", label: "Exclusive" });
  return out;
}

/** "Friends", "Sent you a request", "Request sent", "Follows you", "Following", "3 mutual friends" — like the website. */
export function relationChips(r: { friendship: FriendshipState; followsYou: boolean; isFollowing: boolean; mutualFriends: number }): string[] {
  const out: string[] = [];
  if (r.friendship === "friends") out.push("Friends");
  else if (r.friendship === "incoming") out.push("Sent you a request");
  else if (r.friendship === "outgoing") out.push("Request sent");
  // Friends already says it all; "Following" only while they haven't followed back (website, 2026-12-13)
  if (r.followsYou && r.friendship !== "friends") out.push("Follows you");
  if (r.isFollowing && !r.followsYou && r.friendship !== "friends") out.push("Following");
  if (r.mutualFriends > 0) out.push(`${r.mutualFriends} mutual friend${r.mutualFriends === 1 ? "" : "s"}`);
  return out;
}

/** "Joined July 2026", or null when unknown. */
export function joinedLine(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `Joined ${d.toLocaleDateString("en-US", { month: "long", year: "numeric" })}`;
}

/** What tapping the reputation pill says: the real score, and on your own profile how far the next rank is. */
export function reputationLine(r: { score: number; nextRank?: { name: string } | null; toNext?: number }, own: boolean): string {
  const score = `Reputation score ${r.score.toLocaleString("en-US")}, earned from account age, posts, engagement, friends and verification.`;
  if (!own) return score;
  if (r.nextRank && typeof r.toNext === "number") return `${score} ${r.toNext.toLocaleString("en-US")} points to ${r.nextRank.name}.`;
  return `${score} You're at the top rank.`;
}
