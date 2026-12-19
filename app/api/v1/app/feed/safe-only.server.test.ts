import { beforeEach, describe, expect, it, vi } from "vitest";

/* Mature posts (owner 2026-12-19): the native apps (X-Client ios/android) get them covered unless the member turned them
   on (lib/social/mature.ts); the website still leaves them out. */

type Opts = { matureMode?: string; format?: string; contentType?: string };
const getHomeFeed = vi.fn(async (_opts: Opts) => ({ items: [] as { covered?: true }[], nextOffset: null }));
vi.mock("@/lib/social/home-feed", () => ({ getHomeFeed: (o: Opts) => getHomeFeed(o) }));
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => ({ id: "u1", email: null, via: "bearer" }) }));

import { GET } from "./route";

const call = (client?: string, query = "") => GET(new Request(`https://x/api/v1/app/feed${query}`, { headers: client ? { "X-Client": client } : {} }));

beforeEach(() => getHomeFeed.mockClear());

describe("/api/v1/app/feed sensitive content", () => {
  it.each(["ios", "android"])("covers mature posts for the %s app", async (client) => {
    await call(client);
    expect(getHomeFeed.mock.calls[0]?.[0]).toMatchObject({ matureMode: "cover" });
  });

  it("the website leaves them out, as it always has", async () => {
    await call("web");
    await call();
    expect(getHomeFeed.mock.calls.map((c) => c[0].matureMode)).toEqual(["drop", "drop"]);
  });

  it("varies by client, and never shares a page holding a covered card", async () => {
    const plain = await call("ios");
    expect(plain.headers.get("Vary")).toBe("X-Client");
    getHomeFeed.mockResolvedValueOnce({ items: [{ covered: true }], nextOffset: null });
    expect((await call("ios")).headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("serves the Reels deck and AI Reels only when asked, the home feed otherwise", async () => {
    await call("ios");
    await call("ios", "?format=reel");
    await call("ios", "?format=reel&type=ai_video");
    await call("ios", "?format=bogus&type=bogus");
    expect(getHomeFeed.mock.calls.map((c) => [c[0].format, c[0].contentType])).toEqual([
      ["feed", undefined],
      ["reel", undefined],
      ["reel", "ai_video"],
      ["feed", undefined],
    ]);
  });
});
