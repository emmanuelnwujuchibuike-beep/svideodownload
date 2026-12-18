/** Hands the viewer the rings in the rail's order (taken once when it opens), and opens it on the tapped ring. */
import type { StoryRing } from "@frenzsave/sdk";
import type { useRouter } from "expo-router";

import { railQueue } from "./story-rules";

let queue: StoryRing[] = [];

export function openStories(router: ReturnType<typeof useRouter>, rings: StoryRing[], myId: string | null, userId: string) {
  queue = railQueue(rings, myId);
  router.push({ pathname: "/story", params: { user: userId } });
}

export function takeStoryQueue(): StoryRing[] {
  const q = queue;
  queue = [];
  return q;
}
