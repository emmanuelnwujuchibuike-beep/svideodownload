import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-12-14: "load all of a member's history, not just 200".
  A fake `downloads` table answers like PostgREST: at most 1000 rows per request, whatever range is asked for.
*/
const TOTAL = 2345;
let failFrom: number | null = null;
const rangesAsked: [number, number][] = [];

const rows = Array.from({ length: TOTAL }, (_, i) => ({
  id: `row-${i}`,
  source_url: `https://www.snapchat.com/add/someone?${i}`,
  platform: "snapchat",
  title: `Story ${i}`,
  thumbnail: null,
  format: `snap-${i}~|~video~|~Story~|~100~|~~|~`,
  is_favorite: false,
  created_at: new Date(Date.UTC(2026, 0, 1) - i * 1000).toISOString(),
}));

function query() {
  const q = {
    select: () => q,
    eq: () => q,
    order: () => q,
    range: (from: number, to: number) => {
      rangesAsked.push([from, to]);
      if (failFrom !== null && from >= failFrom) return Promise.resolve({ data: null, error: { message: "boom" } });
      const end = Math.min(to, from + 999); // the server's own 1000-row ceiling
      return Promise.resolve({ data: rows.slice(from, end + 1), error: null });
    },
  };
  return q;
}

vi.mock("@/lib/supabase/client-lazy", () => ({ getClient: async () => ({ from: () => query() }) }));
vi.mock("@/lib/supabase/client-user", () => ({ getClientAuthUser: async () => ({ data: { user: { id: "member-1" } } }) }));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";

describe("history sync loads ALL of a member's history", () => {
  beforeEach(() => {
    failFrom = null;
    rangesAsked.length = 0;
    vi.resetModules();
  });

  it("returns every row, past 200 and past PostgREST's 1000-row page", async () => {
    const { fetchRemote } = await import("./sync");
    const got = await fetchRemote();
    expect(got).toHaveLength(TOTAL);
    expect(new Set(got.map((r) => r.id)).size).toBe(TOTAL);
    expect(got.at(-1)?.title).toBe(`Story ${TOTAL - 1}`);
    expect(rangesAsked).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("keeps the pages that arrived when a later page fails", async () => {
    failFrom = 1000;
    const { fetchRemote } = await import("./sync");
    expect(await fetchRemote()).toHaveLength(1000);
  });
});
