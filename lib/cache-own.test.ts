import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Owner, 2026-11-01: "I added a profile link but it didn't change after saving — it changed when I left the app and
 * came back." The owner's own view must never come from (or go into) the short profile cache, so a read that raced
 * the save can't hand them the old copy. Uses the in-memory backend (no Upstash in tests).
 */
vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
const { cacheGet, cacheSet, getCached, getCachedUnlessOwn } = await import("./cache");

type P = { id: string; website: string };
let n = 0;
beforeEach(() => {
  n++;
});

describe("getCachedUnlessOwn", () => {
  it("🔴 the owner always gets a fresh read, even when an old copy was written back after their save", async () => {
    const key = `t:${n}`;
    // a read that started before the save finishes after it and writes the OLD profile back
    await cacheSet<P>(key, { id: "owner", website: "old.example" }, 30);
    const fresh = await getCachedUnlessOwn<P>(key, 30, async () => ({ id: "owner", website: "new.example" }), (p) => p.id === "owner");
    expect(fresh.website).toBe("new.example");
  });

  it("never writes the owner's copy into the cache", async () => {
    const key = `t:${n}`;
    await getCachedUnlessOwn<P>(key, 30, async () => ({ id: "owner", website: "new.example" }), (p) => p.id === "owner");
    expect(await cacheGet(key)).toBeNull();
  });

  it("other viewers still get the 30-second cache", async () => {
    const key = `t:${n}`;
    const loader = vi.fn(async () => ({ id: "owner", website: "a.example" }));
    await getCachedUnlessOwn<P>(key, 30, loader, () => false);
    await getCachedUnlessOwn<P>(key, 30, loader, () => false);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("teeth: the plain cache serves the stale copy in the same race", async () => {
    const key = `t:${n}`;
    await cacheSet<P>(key, { id: "owner", website: "old.example" }, 30);
    const stale = await getCached<P>(key, 30, async () => ({ id: "owner", website: "new.example" }));
    expect(stale.website).toBe("old.example");
  });
});
