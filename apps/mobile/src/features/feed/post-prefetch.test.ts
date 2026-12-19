import { describe, expect, it, vi } from "vitest";

import { POST_PREFETCH_MS, prefetchPost, takePrefetchedPost } from "./post-prefetch";

const item = (id: string) => ({ id }) as never;

describe("opening a post from a grid", () => {
  it("starts the request once on finger-down and hands it to the page", async () => {
    const load = vi.fn(async (id: string) => item(id));
    prefetchPost("a", load, 1000);
    prefetchPost("a", load, 1100);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await takePrefetchedPost("a", 1200)).toEqual({ id: "a" });
    expect(takePrefetchedPost("a", 1300)).toBeNull(); // handed over once
  });

  it("teeth: a stale request is never shown", () => {
    prefetchPost("b", async (id) => item(id), 0);
    expect(takePrefetchedPost("b", POST_PREFETCH_MS + 1)).toBeNull();
  });
});
