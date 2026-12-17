/**
 * Explore — the Add friend button's state per person. The server is the authority (every action returns the
 * new state); this only seeds the buttons from the member's friends list and applies the answers.
 */
import type { FriendshipState, FriendsList } from "@frenzsave/sdk";

export type FriendStates = Record<string, FriendshipState>;

/** Seed from /api/friends: friends, requests I sent (outgoing), requests sent to me (incoming). */
export function statesFrom(
  list: FriendsList,
  selfId: string | null,
): FriendStates {
  const out: FriendStates = {};
  for (const f of list.friends) out[f.user.id] = "friends";
  for (const r of list.outgoing) out[r.user.id] = "outgoing";
  for (const r of list.incoming) out[r.user.id] = "incoming";
  if (selfId) out[selfId] = "self";
  return out;
}

/** What the button says and does for a state. `null` action = no button (yourself). */
export function buttonFor(state: FriendshipState): {
  label: string;
  action: "request" | "cancel" | "accept" | null;
  quiet: boolean;
} {
  switch (state) {
    case "friends":
      return { label: "Friends", action: null, quiet: true };
    case "outgoing":
      return { label: "Requested", action: "cancel", quiet: true };
    case "incoming":
      return { label: "Accept", action: "accept", quiet: false };
    case "self":
      return { label: "You", action: null, quiet: true };
    default:
      return { label: "Add friend", action: "request", quiet: false };
  }
}
