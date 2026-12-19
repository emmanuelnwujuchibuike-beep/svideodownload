/**
 * The story rings, shared by the feed's rail and the viewer, kept for the life of the app: the rail shows the last
 * rings at once and refreshes behind them; a story you watch turns its ring grey straight away; posting a story
 * refreshes the rings so your own ring appears.
 */
import type { StoryRing } from "@frenzsave/sdk";
import { useEffect, useSyncExternalStore } from "react";

import { getApi } from "@/lib/api";

import { withSeen, withoutStory } from "./story-rules";

type State = { key: string | null; rings: StoryRing[]; at: number };
let state: State = { key: null, rings: [], at: 0 };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};

/** Rings older than this are refetched when the rail shows. */
export const RINGS_FRESH_MS = 20_000;

let inflight: { key: string; p: Promise<void> } | null = null;
/** Fetch the rings for this member (key = their id, or "anon"). Keeps the old ones on a failed fetch. */
export function refreshStoryRings(key: string = state.key ?? "anon"): Promise<void> {
  if (inflight?.key === key) return inflight.p;
  const p: Promise<void> = getApi()
    .storyRings("all")
    .then(
      // a sign-in that changed meanwhile wins: these rings were someone else's
      (rings) => {
        if ((inflight?.key ?? key) === key) set({ key, rings, at: Date.now() });
      },
      () => undefined,
    )
    .finally(() => {
      if (inflight?.key === key) inflight = null;
    });
  inflight = { key, p };
  return p;
}

export function storyRingsNow(): StoryRing[] {
  return state.rings;
}

export function markStorySeen(storyId: string) {
  set({ ...state, rings: withSeen(state.rings, storyId) });
}

/** Your story deleted: it leaves the rail at once. */
export function dropStory(storyId: string) {
  set({ ...state, rings: withoutStory(state.rings, storyId) });
}

/** Sign-out: nobody else's rings stay on screen. */
export function clearStoryRings() {
  set({ key: null, rings: [], at: 0 });
}

/** The rings for this member; fetched when missing, stale or someone else's. `wait`: the sign-in isn't read yet. */
export function useStoryRings(key: string, wait = false): StoryRing[] {
  const snap = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
  useEffect(() => {
    if (wait) return;
    if (state.key !== key || Date.now() - state.at > RINGS_FRESH_MS) void refreshStoryRings(key);
  }, [key, wait]);
  return snap.key === key ? snap.rings : [];
}
