import { beforeEach, describe, expect, it, vi } from "vitest";

/* The native apps (X-Client ios/android) always get the feed with sensitive posts removed; the website is unchanged. */

const getHomeFeed = vi.fn(async (_opts: { safeOnly?: boolean }) => ({ items: [], nextOffset: null }));
vi.mock("@/lib/social/home-feed", () => ({ getHomeFeed: (o: { safeOnly?: boolean }) => getHomeFeed(o) }));
vi.mock("@/lib/api/authenticate", () => ({ getSessionUser: async () => ({ id: "u1", email: null, via: "bearer" }) }));

import { GET } from "./route";

const call = (client?: string) => GET(new Request("https://x/api/v1/app/feed", { headers: client ? { "X-Client": client } : {} }));

beforeEach(() => getHomeFeed.mockClear());

describe("/api/v1/app/feed sensitive content", () => {
  it.each(["ios", "android"])("always filters for the %s app", async (client) => {
    await call(client);
    expect(getHomeFeed.mock.calls[0]?.[0]).toMatchObject({ safeOnly: true });
  });

  it("leaves the website's behaviour to the member's own setting", async () => {
    await call("web");
    await call();
    expect(getHomeFeed.mock.calls.map((c) => c[0].safeOnly)).toEqual([false, false]);
  });
});
