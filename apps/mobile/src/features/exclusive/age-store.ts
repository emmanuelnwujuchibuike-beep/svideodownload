/**
 * My 18+ check, read once per sign-in and shared by the gate, the age screen and the Mature setting.
 * A failed read leaves it unknown (null): the gate never blocks on a round trip that didn't come back.
 */
import type { AgeState } from "@frenzsave/sdk";
import { useEffect, useSyncExternalStore } from "react";

import { getApi } from "@/lib/api";

type State = { key: string | null; age: AgeState | null };
let state: State = { key: null, age: null };
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  listeners.forEach((l) => l());
};

let inflight: string | null = null;
/** Read my age state for this member (key = their id). */
export function refreshAge(key: string): Promise<void> {
  if (inflight === key) return Promise.resolve();
  inflight = key;
  return getApi()
    .ageState()
    .then(
      (age) => {
        if (inflight === key) set({ key, age });
      },
      () => undefined,
    )
    .finally(() => {
      if (inflight === key) inflight = null;
    });
}

/** After answering the check: the server's own answer becomes mine at once. */
export function setAge(key: string, age: AgeState) {
  set({ key, age });
}

export function clearAge() {
  inflight = null;
  set({ key: null, age: null });
}

/** My age state, or null while unknown. `key` null = signed out (nothing is read). */
export function useAge(key: string | null): AgeState | null {
  const snap = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
  );
  useEffect(() => {
    if (key && snap.key !== key) void refreshAge(key);
  }, [key, snap.key]);
  return key && snap.key === key ? snap.age : null;
}
