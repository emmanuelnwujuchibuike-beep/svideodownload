import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));

import { providerCanStart } from "./oauth-providers";

const BASE = "https://example.supabase.co";

afterEach(() => vi.unstubAllGlobals());

describe("X button shows only when Supabase can really start an X sign-in", () => {
  it("a redirect to the provider means enabled", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://x.com/i/oauth2/authorize" } })));
    expect(await providerCanStart("x", BASE)).toBe(true);
  });

  it("400 'provider is not enabled' means hidden", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ code: 400, msg: "Unsupported provider: provider is not enabled" }), { status: 400 })),
    );
    expect(await providerCanStart("x", BASE)).toBe(false);
  });

  it("a network error or timeout fails closed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("timeout"))));
    expect(await providerCanStart("x", BASE)).toBe(false);
  });

  it("no Supabase URL configured → hidden, and nothing is fetched", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await providerCanStart("x", "")).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });

  it("asks the authorize endpoint without following the redirect", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302 }));
    vi.stubGlobal("fetch", f);
    await providerCanStart("x", BASE);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/v1/authorize?provider=x`);
    expect(init.redirect).toBe("manual");
  });
});
