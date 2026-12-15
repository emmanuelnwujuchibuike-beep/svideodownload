/**
 * PRIVATE HISTORY — the unlocked session's media, in MEMORY only (owner 2026-12-15: "i dont want private videos to load
 * everytime a user click").
 *
 * A private file or picture opened while Private is unlocked is kept here, so opening it again is instant. It is never
 * written to the device (no IndexedDB, no Cache Storage — the brief's rule for private items), and it is emptied the
 * moment Private locks or the Private tab closes (private-view.tsx). A page reload empties it too.
 *
 * Oldest-first eviction above MAX_BYTES, so a long unlocked session can't grow without bound on a phone.
 */
const MAX_BYTES = 300 * 1024 * 1024;

const store = new Map<string, Blob>();
let bytes = 0;

export function getSessionMedia(key: string): Blob | null {
  const b = store.get(key);
  if (!b) return null;
  // most recently used goes to the back of the eviction line
  store.delete(key);
  store.set(key, b);
  return b;
}

export function keepSessionMedia(key: string, blob: Blob): void {
  if (blob.size > MAX_BYTES) return;
  const old = store.get(key);
  if (old) {
    bytes -= old.size;
    store.delete(key);
  }
  store.set(key, blob);
  bytes += blob.size;
  for (const [k, b] of store) {
    if (bytes <= MAX_BYTES) break;
    store.delete(k);
    bytes -= b.size;
  }
}

/** Lock / leaving Private: drop every private file and picture held in memory. */
export function clearSessionMedia(): void {
  store.clear();
  bytes = 0;
}
