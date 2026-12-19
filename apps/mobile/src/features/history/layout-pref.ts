/**
 * How History lays out its saves (owner 2026-12-19: "should be grid like the explore grid by default then users can
 * set it for list form"). Grid unless the member chose list; the choice is kept on this phone, next to History itself.
 */
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

export type HistoryLayout = "grid" | "list";
export const DEFAULT_LAYOUT: HistoryLayout = "grid";
const FILE_NAME = "frenz-history-layout.txt";

/** Only "list" is a choice; anything else (nothing saved, a bad file) is the grid. */
export const parseLayout = (raw: string | null | undefined): HistoryLayout => (raw?.trim() === "list" ? "list" : DEFAULT_LAYOUT);

let layout: HistoryLayout = DEFAULT_LAYOUT;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded) return;
  loaded = true;
  void (async () => {
    try {
      const f = new File(Paths.document, FILE_NAME);
      if (!f.exists) return;
      const next = parseLayout(await f.text());
      if (next !== layout) {
        layout = next;
        listeners.forEach((l) => l());
      }
    } catch {
      /* unreadable: the grid */
    }
  })();
}

export function setHistoryLayout(next: HistoryLayout): void {
  layout = next;
  listeners.forEach((l) => l());
  try {
    const f = new File(Paths.document, FILE_NAME);
    if (!f.exists) f.create();
    f.write(next);
  } catch {
    /* not kept: it still applies until the app closes */
  }
}

export function useHistoryLayout(): HistoryLayout {
  load();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => layout,
  );
}
