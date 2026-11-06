import { postIngest } from "@/lib/analytics/ingest";

/**
 * House ad impressions and clicks (migration 0325), counted apart from paid campaigns. Same cheap path as paid ad events:
 * batched straight to Postgres, with no server function per event. One timeout, never an interval, and it sends what is
 * queued when the page is hidden.
 */
type Row = { slot: string; kind: "impression" | "click" };

const MAX = 20;
const WAIT_MS = 10_000;
let queue: Row[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

export function flushHouseEvents(unloading = false): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const rows = queue;
  queue = [];
  void postIngest("track_house_ad_events", { p_rows: rows }, unloading);
}

export function trackHouseEvent(slot: string, kind: Row["kind"]): void {
  queue.push({ slot, kind });
  if (!listening && typeof document !== "undefined") {
    listening = true;
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushHouseEvents(true);
    });
  }
  if (queue.length >= MAX) return flushHouseEvents();
  timer ??= setTimeout(() => flushHouseEvents(), WAIT_MS);
}

export function __houseQueue(): readonly Row[] {
  return queue;
}

export function __resetHouseEvents(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = [];
}
