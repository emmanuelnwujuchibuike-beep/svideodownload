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
  // a lock also stops every warm, running or queued, and releases anyone waiting on one
  queue.length = 0;
  for (const c of warming.values()) c.abort();
  warming.clear();
  for (const r of resolvers.values()) r(null);
  resolvers.clear();
  pending.clear();
}

/*
  ── WARMED BEFORE THEY ARE OPENED (owner 2026-12-16: "every media moved to private redownload again and make users wait
  as they watch 1 to 2 to 3 … they should warm up immediately they are moved to private … and as they watch the next one
  prefetch") ────────────────────────────────────────────────────────────────────────────────────────────────────────
  · Move to Private hands this store the copy the device already had (client.ts) before deleting it from the device.
  · Unlocking warms the first few items; watching one warms the next ones (private-view.tsx, download-player.tsx).
  · One at a time, from the member's own private storage only (fetchVaultCopy: no worker, no daily-limit unit, never the
    original link), into MEMORY — never the device. A clip the player opens while it is still warming is awaited
    (`pendingSessionMedia`), never downloaded a second time.
*/
const warming = new Map<string, AbortController>();
const pending = new Map<string, Promise<Blob | null>>();
const resolvers = new Map<string, (b: Blob | null) => void>();
const queue: { key: string; run: (signal: AbortSignal) => Promise<Blob | null> }[] = [];
let busy = false;

/** The warm already fetching `key`, if any — the player waits for it instead of starting again. */
export function pendingSessionMedia(key: string): Promise<Blob | null> | null {
  const p = pending.get(key);
  if (!p) return null;
  // the one being opened jumps the line: it never waits behind warms for clips nobody has tapped yet
  const at = queue.findIndex((j) => j.key === key);
  if (at > 0) queue.unshift(...queue.splice(at, 1));
  return p;
}

/**
 * Queue a warm for `key` (no-op when held or already queued). `fetchBlob` returns the file or null; anything it throws
 * is swallowed — the player still fetches on open.
 */
export function warmSessionMedia(key: string, fetchBlob: (signal: AbortSignal) => Promise<Blob | null>): void {
  if (store.has(key) || pending.has(key)) return;
  let resolve!: (b: Blob | null) => void;
  pending.set(key, new Promise<Blob | null>((r) => (resolve = r)));
  resolvers.set(key, resolve);
  queue.push({
    key,
    run: async (signal) => {
      try {
        const b = await fetchBlob(signal);
        if (b && b.size > 0 && !signal.aborted) keepSessionMedia(key, b);
        resolve(b && !signal.aborted ? b : null);
        return b;
      } catch {
        resolve(null);
        return null;
      } finally {
        pending.delete(key);
        resolvers.delete(key);
      }
    },
  });
  void pump();
}

async function pump(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const c = new AbortController();
      warming.set(job.key, c);
      await job.run(c.signal);
      warming.delete(job.key);
    }
  } finally {
    busy = false;
  }
}
