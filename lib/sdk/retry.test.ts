import { afterEach, describe, expect, it, vi } from "vitest";

import { FrenzsaveClient } from "./client";

/* "Sometimes when I enter the app it shows this error on all pages, then they show after I press refresh" (owner,
   2026-12-18): the first request after the app opens can fail while the phone's connection wakes. Reads retry. */
const ok = () => new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } });

afterEach(() => vi.useRealTimers());

describe("action reads ride out a dropped connection", () => {
  it("retries a read that failed on the network, and succeeds", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetch = vi.fn(async () => {
      calls++;
      if (calls < 3) throw new TypeError("Network request failed");
      return ok();
    });
    const api = new FrenzsaveClient({ baseUrl: "https://www.frenzsave.com", fetch: fetch as unknown as typeof globalThis.fetch });
    const p = api.starredMessages();
    await vi.runAllTimersAsync();
    await expect(p).resolves.toEqual([]);
    expect(calls).toBe(3);
  });

  it("gives up after its retries with the network error", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(async () => {
      throw new TypeError("Network request failed");
    });
    const api = new FrenzsaveClient({ baseUrl: "https://www.frenzsave.com", fetch: fetch as unknown as typeof globalThis.fetch });
    const p = api.starredMessages().catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    expect(((await p) as { code: string }).code).toBe("network");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("never repeats a write (it may have landed)", async () => {
    const fetch = vi.fn(async () => {
      throw new TypeError("Network request failed");
    });
    const api = new FrenzsaveClient({ baseUrl: "https://www.frenzsave.com", fetch: fetch as unknown as typeof globalThis.fetch });
    await expect(api.votePoll("p1", 0)).rejects.toMatchObject({ code: "network" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
