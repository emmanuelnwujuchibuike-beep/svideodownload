/**
 * History on this phone: a JSON file in the app's documents folder. It stays until the app is uninstalled or
 * its storage is cleared — never trimmed, never cleared on its own. Web (the dev preview) keeps it in
 * localStorage. Reads once, writes after every change (one write at a time, the newest wins).
 */
import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import {
  addRecord,
  clearAll,
  parseStored,
  remove,
  update,
  type HistoryRecord,
} from "./history-state";

const FILE_NAME = "frenz-history-v1.json";
const WEB_KEY = "frenz.history.v1";

let items: HistoryRecord[] = [];
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function file(): File {
  return new File(Paths.document, FILE_NAME);
}

async function readStored(): Promise<string | null> {
  if (Platform.OS === "web") {
    try {
      return globalThis.localStorage?.getItem(WEB_KEY) ?? null;
    } catch {
      return null;
    }
  }
  const f = file();
  return f.exists ? await f.text() : null;
}

let writing: Promise<void> = Promise.resolve();
function persist() {
  const snapshot = JSON.stringify(items);
  writing = writing
    .then(async () => {
      if (Platform.OS === "web") {
        globalThis.localStorage?.setItem(WEB_KEY, snapshot);
        return;
      }
      const f = file();
      if (!f.exists) f.create();
      await f.write(snapshot);
    })
    .catch(() => {
      /* storage full or refused: what's on screen stays; the next change tries again */
    });
}

export function loadHistory(): Promise<void> {
  if (loaded) return Promise.resolve();
  loading ??= readStored()
    .then((raw) => {
      // A change made before the file finished reading is kept on top of what was stored.
      const stored = parseStored(raw);
      const pending = items;
      items = stored;
      for (const r of [...pending].reverse()) items = addRecord(items, r);
    })
    .catch(() => undefined)
    .finally(() => {
      loaded = true;
      emit();
    });
  return loading;
}

function set(next: HistoryRecord[]) {
  items = next;
  emit();
  void loadHistory().then(persist);
}

export const history = {
  add: (r: HistoryRecord) => set(addRecord(items, r)),
  setFavorite: (id: string, favorite: boolean) =>
    set(update(items, id, { favorite })),
  setPrivate: (ids: readonly string[], isPrivate: boolean) =>
    set(ids.reduce((l, id) => update(l, id, { private: isPrivate }), items)),
  remove: (ids: readonly string[]) => set(remove(items, ids)),
  clearAll: (includePrivate = false) => set(clearAll(items, includePrivate)),
};

function subscribe(l: () => void) {
  listeners.add(l);
  void loadHistory();
  return () => listeners.delete(l);
}

const EMPTY: HistoryRecord[] = [];
/** The whole history, newest first, plus whether the stored file has been read yet. */
export function useHistory(): { items: HistoryRecord[]; ready: boolean } {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY,
  );
  const ready = useSyncExternalStore(
    subscribe,
    () => loaded,
    () => false,
  );
  return { items: list, ready };
}
