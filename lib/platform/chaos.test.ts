import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  CHAOS / RECOVERY — failure injection on the dependencies that DO fail (2026-10-31)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * The admin Quality page listed "Chaos / recovery" as PLANNED. AGENTS.md rule 4: "Fail open on
 * non-critical reads; never gate a critical action on a round trip" — and the privacy reads fail
 * CLOSED. This suite breaks each dependency on purpose and asserts the side it fails to:
 *
 *   Redis down (every call throws)              the cache is skipped, the real answer still comes back
 *   Redis slow/garbage                          a write or delete that throws never breaks the request
 *   Database errors on story settings           the defaults (never wider than "everyone")
 *   Database errors on the story hide-list      FAILS CLOSED: other people's stories are withheld
 *   A missing 0313 table (not yet applied)      treated as "nobody hidden" — the app keeps working
 */

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("@upstash/redis");
  vi.unstubAllEnvs();
});

describe("Redis outage", () => {
  it("getCached still answers from the loader when every Redis call throws", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "x");
    const boom = () => Promise.reject(new Error("ECONNRESET"));
    vi.doMock("@upstash/redis", () => ({ Redis: { fromEnv: () => ({ get: boom, set: boom, del: boom }) } }));
    const { getCached, cacheDelete, cacheBackend } = await import("@/lib/cache");
    expect(cacheBackend).toBe("redis"); // the outage path is the one under test, not the memory fallback
    let calls = 0;
    const v = await getCached("chaos:k", 20, async () => (++calls, { ok: true }));
    expect(v).toEqual({ ok: true });
    expect(calls).toBe(1);
    await expect(cacheDelete("chaos:k")).resolves.not.toThrow();
  });

  it("teeth: with a WORKING Redis the second read is served from cache (so the test above measures the outage)", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.invalid");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "x");
    const store = new Map<string, unknown>();
    vi.doMock("@upstash/redis", () => ({
      Redis: { fromEnv: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => void store.set(k, v), del: async (k: string) => void store.delete(k) }) },
    }));
    const { getCached } = await import("@/lib/cache");
    let calls = 0;
    await getCached("chaos:w", 20, async () => ++calls);
    await getCached("chaos:w", 20, async () => ++calls);
    expect(calls).toBe(1);
  });
});

/** A fake Supabase client whose every query resolves to `result` (or rejects). */
function fakeDb(result: { data: unknown; error: { message: string } | null } | "reject") {
  const q: Record<string, unknown> = {};
  const settle = () => (result === "reject" ? Promise.reject(new Error("socket hang up")) : Promise.resolve(result));
  for (const m of ["select", "eq", "in", "order", "limit"]) q[m] = () => q;
  q.maybeSingle = settle;
  q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => settle().then(ok, bad);
  return { from: () => q } as never;
}

describe("database trouble on story privacy (0313)", () => {
  it("settings read errors → the defaults", async () => {
    const { readStorySettings, DEFAULT_STORY_SETTINGS } = await import("@/lib/social/story-settings");
    expect(await readStorySettings(fakeDb("reject"), "u")).toEqual(DEFAULT_STORY_SETTINGS);
    expect(await readStorySettings(fakeDb({ data: null, error: { message: "timeout" } }), "u")).toEqual(DEFAULT_STORY_SETTINGS);
  });

  it("hide-list errors → FAIL CLOSED (others' stories withheld)", async () => {
    const { viewerStoryRules } = await import("@/lib/social/story-settings");
    expect((await viewerStoryRules(fakeDb("reject"), "viewer", ["a", "b"])).known).toBe(false);
    expect((await viewerStoryRules(fakeDb({ data: null, error: { message: "canceling statement due to statement timeout" } }), "viewer", ["a"])).known).toBe(false);
  });

  it("an unapplied 0313 (missing table) → nobody hidden, the app keeps working", async () => {
    const { viewerStoryRules } = await import("@/lib/social/story-settings");
    const r = await viewerStoryRules(fakeDb({ data: null, error: { message: "Could not find the table 'public.story_hidden_from' in the schema cache" } }), "viewer", ["a"]);
    expect(r.known).toBe(true);
    expect(r.hiddenBy.size).toBe(0);
  });

  it("the viewer's own stories need no reads at all", async () => {
    const { viewerStoryRules } = await import("@/lib/social/story-settings");
    expect((await viewerStoryRules(fakeDb("reject"), "me", ["me"])).known).toBe(true);
  });
});
