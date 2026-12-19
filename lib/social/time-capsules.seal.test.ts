import { beforeEach, describe, expect, it, vi } from "vitest";

const inserted: unknown[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ insert: async (row: unknown) => (inserted.push(row), { error: null }) }) }),
}));

import { sealTimeCapsule } from "./time-capsules";

const NOW = Date.parse("2026-12-19T12:00:00Z");

describe("sealing a capsule (the website and the app share this)", () => {
  beforeEach(() => void (inserted.length = 0));
  it("writes under the session's member only, trimmed", async () => {
    const r = await sealTimeCapsule("u1", { title: " Hi ", message: " later ", unlockAt: "2027-01-01T00:00:00Z", user_id: "someone-else" } as never, NOW);
    expect(r).toEqual({ ok: true });
    expect(inserted).toEqual([{ user_id: "u1", title: "Hi", message: "later", unlock_at: "2027-01-01T00:00:00.000Z" }]);
  });
  it("refuses a date under an hour away, an empty message and a bad date — nothing written", async () => {
    expect((await sealTimeCapsule("u1", { title: "a", message: "b", unlockAt: "2026-12-19T12:30:00Z" }, NOW)).ok).toBe(false);
    expect((await sealTimeCapsule("u1", { title: "a", message: "  ", unlockAt: "2027-01-01T00:00:00Z" }, NOW)).ok).toBe(false);
    expect((await sealTimeCapsule("u1", { title: "a", message: "b", unlockAt: "soon" }, NOW)).ok).toBe(false);
    expect(inserted).toEqual([]);
  });
});
