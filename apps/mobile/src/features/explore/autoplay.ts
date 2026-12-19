/**
 * Explore's grid plays its videos ONE AFTER ANOTHER, in order (owner 2026-12-19: "the grid in explore should auto
 * play one after the order"). The cards on screen line up top-left to bottom-right; the first plays a silent preview
 * for PREVIEW_MS, then the next, round and round. Only one card ever decodes video, so the page stays cool and smooth.
 *
 * The playing card uses the watch page's pooled player (features/video/player-pool.ts), so a tap on it opens a video
 * that is already loaded — the preview doubles as the warm-up.
 */
import { useSyncExternalStore } from "react";

export const PREVIEW_MS = 4000;

let order: string[] = [];
let current: string | null = null;
let running = false;
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function stopTimer() {
  if (timer) clearTimeout(timer);
  timer = null;
}

function step() {
  stopTimer();
  if (!running || order.length === 0) {
    if (current !== null) {
      current = null;
      emit();
    }
    return;
  }
  const at = current ? order.indexOf(current) : -1;
  current = order[(at + 1) % order.length] ?? null;
  emit();
  timer = setTimeout(step, PREVIEW_MS);
}

/** The cards on screen, in reading order (ids of videos that can play). The playing one keeps its turn if still there. */
export function setVisible(ids: string[]) {
  const same = ids.length === order.length && ids.every((x, i) => x === order[i]);
  if (same) return;
  order = ids;
  if (!running) return;
  if (!current || !order.includes(current)) {
    current = null;
    step();
  }
}

/** Explore on screen and the app in front: previews run; otherwise nothing plays. */
export function setRunning(on: boolean) {
  if (on === running) return;
  running = on;
  if (on) step();
  else {
    stopTimer();
    current = null;
    emit();
  }
}

/** A card asks whether it is its turn. */
export function useIsPreviewing(id: string): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current === id,
    () => false,
  );
}

/** For tests. */
export function previewingNow(): string | null {
  return current;
}
