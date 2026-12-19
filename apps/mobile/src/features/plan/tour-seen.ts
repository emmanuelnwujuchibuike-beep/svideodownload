/**
 * Which paid plan this phone already welcomed each member to, so the Pro tour opens once per plan (pro-tour.ts
 * shouldShowTour). Kept on the phone; best effort — an unreadable file shows the tour once more, never less.
 */
import { deviceMap } from "@/lib/device-json";

const store = deviceMap("frenz-pro-tour.json", "frenz.pro-tour.v1");

export function tourShownFor(member: string): Promise<string | null> {
  return store.get(member);
}

export function markTourShown(member: string, plan: string): Promise<void> {
  return store.set(member, plan);
}
